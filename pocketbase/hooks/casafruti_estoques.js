// ============================================================================
// CASAFRUTI — ESTOQUES (D176: gestão de estoque por produto)
// GET /backend/v1/casafruti/estoques?ano=2026&mes=11
// GET /backend/v1/casafruti/estoques?empresa=11&cobertura=999&vendas_ini=..&vendas_fim=..&compras_ini=..&compras_fim=..
//
// CRITÉRIOS DEFINIDOS PELO DONO (27/11/2026)
//  · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
//  · O período de inventário é o ÚLTIMO inventário existente de cada loja.
//  · Vendas e compras: padrão dos últimos 30 dias, PRÉ-PREENCHIDO e editável
//    (são pedidos ao usuário ao clicar no card).
//  · :P_COBERTURA é de PREENCHIMENTO OBRIGATÓRIO — a tela pede antes de
//    consultar. Não existe "null".
//  · :TOP50 é ignorado: sempre todos os itens.
//  · Excluir SOMENTE as ADM's; CD's participam.
//
// ARQUITETURA (mesma do inventário, pelo mesmo motivo)
// A D176 chama SNK_PRECO e CFSA_GET_CUSTO_MEDIO_GER por produto. Medi:
//   · SNK_PRECO em 1 produto: 2 s
//   · custo+saldo de 1 loja (3.934 itens): 8 s
// Rodar as 11 lojas de uma vez estoura o tempo do request. Então:
//   · CARD  → resumo leve (data e itens), depois agregado por loja, cacheado
//   · DETALHE → uma loja por vez, cacheado por (loja + inventário + parâmetros)
//
// STATUS (as 4 categorias da D176, com a ordem do ERP — ela importa):
//   1) RUPTURA  saldo = 0 e vendeu
//   2) SEM GIRO saldo > 0 e não vendeu
//   3) EXCESSO  dias de venda > 31
//   4) NORMAL   o resto
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1

    const ehAdm = function (razao) {
      const t = String(razao || '')
        .toUpperCase()
        .trim()
      return t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
    }

    const isoData = function (v) {
      if (!v) return null
      const s = String(v).trim()
      if (s.indexOf('-') > 0) return s.slice(0, 10)
      const so = s.replace(/[^0-9]/g, '')
      if (so.length >= 8) return so.slice(4, 8) + '-' + so.slice(2, 4) + '-' + so.slice(0, 2)
      return null
    }
    const dBr = function (iso) {
      if (!iso) return ''
      const p = String(iso).slice(0, 10).split('-')
      return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    // credenciais da Casafruti (o X-Token é o que aponta a base)
    let credCasa = null
    try {
      const cfgRec = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgRec) {
        let cc = {}
        try {
          const s1 = cfgRec.getString('config')
          if (s1) cc = JSON.parse(s1)
        } catch (_) {}
        if (!cc || !Object.keys(cc).length) {
          try {
            const o1 = cfgRec.get('config')
            if (o1 && typeof o1 === 'object') cc = o1
            else if (typeof o1 === 'string' && o1) cc = JSON.parse(o1)
          } catch (_) {}
        }
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('•') === -1 ? s : ''
        }
        credCasa = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {
      credCasa = null
    }
    if (!credCasa || !credCasa.x_token) {
      return e.json(400, {
        ok: false,
        erro: 'X-Token da Casafruti não configurado (Integrações → Sankhya → aba CASAFRUTI).',
      })
    }

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credCasa,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 180,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 150) }
      }
    }

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }

    // ---------------- listas base (empresas + último inventário) ----------------
    /**
     * NOME DAS LOJAS SEM QUALIFICAR O SCHEMA — item 0.1 (04/12/2026)
     * =============================================================
     * Na base Casafruti o prefixo `SANKHYA.` não resolve pelo gateway e a
     * consulta falha — aí a lista de lojas vem sem nome e o filtro mostra
     * só o número, exatamente como no print do dono (que não vê a loja 14).
     *
     * `TSIEMP` sem prefixo funciona em todas as outras consultas desta rota.
     * O qualificado fica como fallback.
     */
    let rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM TSIEMP ORDER BY CODEMP')
    if (rEmp.erro || !(rEmp.rows || []).length) {
      rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    }
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })

    const rUlt = rodar(
      'SELECT CODEMP, MAX(DTCONTAGEM) ULT, COUNT(DISTINCT CODPROD) ITENS ' +
        'FROM TGFCTE WHERE SEQUENCIA IN (1,2) GROUP BY CODEMP ORDER BY CODEMP',
    )
    if (rUlt.erro) return e.json(502, { ok: false, erro: 'inventarios: ' + rUlt.erro })

    const porCodemp = {}
    for (const row of rUlt.rows || []) {
      const c = n(row[0])
      if (c === null) continue
      porCodemp[String(c)] = { ult_data: isoData(row[1]), itens: n(row[2]) || 0 }
    }

    const empresas = []
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const codemp = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (codemp === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      const inv = porCodemp[String(codemp)]
      if (!inv || !inv.ult_data) continue
      empresas.push({ codemp: codemp, empresa: nome, ult_data: inv.ult_data, itens: inv.itens })
    }

    // ---------------- DETALHE DE UMA LOJA ----------------
    const empUnica = parseInt(String(q.empresa || ''), 10)
    if (empUnica) {
      const alvo = empresas.filter(function (x) {
        return x.codemp === empUnica
      })[0]
      if (!alvo) {
        return e.json(404, { ok: false, erro: 'Empresa não encontrada ou é administrativa.' })
      }

      // COBERTURA é OBRIGATÓRIA (decisão do dono). 999 = sem corte.
      // COBERTURA OBRIGATÓRIA — padrão 0 na tela (decisão do dono 27/11/2026).
      // "Deixar 0": o campo abre com 0, que não corta nada (todo produto tem
      // dias >= 0). O usuário troca pelo número que quiser. Continua sendo
      // obrigatoriamente preenchido — vazio é recusado para não consultar à toa.
      const cobRaw = String(q.cobertura === undefined ? '' : q.cobertura).trim()
      if (cobRaw === '') {
        return e.json(400, {
          ok: false,
          erro: 'Informe os dias de cobertura (use 0 para não filtrar). A tela mostra os produtos com giro igual ou acima do número digitado.',
        })
      }
      const cobNum = parseInt(cobRaw, 10)
      if (isNaN(cobNum) || cobNum < 0) {
        return e.json(400, {
          ok: false,
          erro: 'Cobertura inválida: informe um número de dias (ex.: 30, 60, 999).',
        })
      }
      const cobertura = cobNum

      // janelas de vendas/compras — padrão: últimos 30 dias
      const hoje = new Date()
      const fmt = function (d) {
        const dd = String(d.getUTCDate()).padStart(2, '0')
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
        return dd + '/' + mm + '/' + d.getUTCFullYear()
      }
      const ha30 = new Date(hoje.getTime() - 30 * 86400000)
      const vIni = String(q.vendas_ini || fmt(ha30)).trim()
      const vFim = String(q.vendas_fim || fmt(hoje)).trim()
      const cIni = String(q.compras_ini || fmt(ha30)).trim()
      const cFim = String(q.compras_fim || fmt(hoje)).trim()

      const validarData = function (s) {
        return /^\d{2}\/\d{2}\/\d{4}$/.test(s) ? s : null
      }
      if (!validarData(vIni) || !validarData(vFim) || !validarData(cIni) || !validarData(cFim)) {
        return e.json(400, { ok: false, erro: 'Datas devem estar no formato DD/MM/AAAA.' })
      }

      const dIso = alvo.ult_data
      const dRef = dBr(dIso)
      /**
       * TIPO DE ESTOQUE NA CHAVE DO CACHE — item l.a (05/12/2026)
       * =======================================================
       * A chave não distinguia `inventario` de `atual`. Com "saldo atual"
       * marcado, o detalhe servia o cache do INVENTÁRIO — daí o valor da
       * loja no nível 2 não bater com o card.
       */
      const chaveCache =
        'casafruti_est_' +
        empUnica +
        '_' +
        (String(q.tipo_estoque || '') === 'atual' ? 'atual_' : 'inv_') +
        dIso.replace(/-/g, '') +
        '_' +
        String(cobertura) +
        '_' +
        vIni.replace(/\//g, '') +
        vFim.replace(/\//g, '') +
        '_' +
        cIni.replace(/\//g, '') +
        cFim.replace(/\//g, '')

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveCache + "'")
      } catch (_) {}
      if (rec) {
        try {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.codemp === empUnica) return e.json(200, g)
        } catch (_) {}
      }

      // dias corridos entre as datas de vendas (para o giro diário)
      const diasVenda = (function () {
        const p1 = vFim.split('/')
        const p2 = vIni.split('/')
        const d1 = new Date(Number(p1[2]), Number(p1[1]) - 1, Number(p1[0]))
        const d2 = new Date(Number(p2[2]), Number(p2[1]) - 1, Number(p2[0]))
        const dif = Math.round((d1.getTime() - d2.getTime()) / 86400000) + 1
        return dif > 0 ? dif : 1
      })()

      // Tabelas de preço por empresa (mesma regra da D176 do ERP)
      const tabOferta =
        [1, 3, 4, 7, 8, 12, 13].indexOf(empUnica) >= 0
          ? 14
          : 9 === empUnica || 10 === empUnica
            ? 15
            : 'NULL'
      const tabLoja =
        empUnica === 1
          ? 4
          : empUnica === 3
            ? 5
            : empUnica === 4
              ? 6
              : empUnica === 6
                ? 7
                : empUnica === 7
                  ? 8
                  : empUnica === 8
                    ? 9
                    : empUnica === 9
                      ? 10
                      : empUnica === 10
                        ? 11
                        : empUnica === 12
                          ? 12
                          : empUnica === 13
                            ? 13
                            : 'NULL'
      const tabNormal = empUnica === 6 ? 3 : 2

      /**
       * FONTE DO SALDO: TGFCTE OU TGFEST — item l.a (05/12/2026)
       * ======================================================
       * O DONO: "somente quando 'saldo atual' está marcado, o Valor do
       * Estoque no card não bate com o rodapé do nível 1 e o valor por loja
       * do nível 1 está diferente do totalizador do nível 2. Ex: Rio 2 e
       * Araruama."
       *
       * MEDIDO (emp8, nov/26):
       *   card (saldo atual, TGFEST) ........ R$ -971.710,22
       *   nível 1 (TGFEST, mesma fonte) ..... R$ -971.710,22  ✅ batem
       *   nível 2 (TGFCTE, inventário) ...... R$  834.666,52  ❌ outra fonte
       *
       * CAUSA: o detalhe (nível 2) tinha `TGFCTE` FIXO — ignorava o
       * `tipo_estoque` que o card mandava. Com "saldo atual" marcado, o card
       * e o nível 1 mostravam TGFEST e o nível 2 mostrava inventário.
       *
       * CORREÇÃO: a fonte do saldo passa a seguir o parâmetro. Em `atual`, o
       * B lê `TGFEST.ESTOQUE` (o saldo de hoje, com negativos como dado real);
       * em `inventario`, continua `TGFCTE.QTDEST` na data da contagem.
       *
       * O custo é o mesmo dos dois lados: `CFSA_GET_CUS_MED_SEM_ICMS`.
       */
      const modoAtual = String(q.tipo_estoque || '') === 'atual'
      const CTE_BASE = modoAtual
        ? 'WITH B AS ( ' +
          '  SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
          '         NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
          '  FROM TGFEST EST ' +
          '  WHERE EST.CODEMP = ' +
          empUnica +
          '  GROUP BY EST.CODEMP, EST.CODPROD ' +
          '), '
        : 'WITH B AS ( ' +
          '  SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
          '         SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END) QTDESTSD, ' +
          '         SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST ELSE 0 END) QTDINV ' +
          '  FROM TGFCTE CTE ' +
          '  WHERE CTE.CODEMP = ' +
          empUnica +
          '    AND CTE.SEQUENCIA IN (1,2) ' +
          "    AND CTE.DTCONTAGEM = TO_DATE('" +
          dRef +
          "','DD/MM/YYYY') " +
          '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
          '), '

      /**
       * `AJ` (ajuste de quantidade do dia do inventário) é usado pelo TOTAL
       * agregado e pela grade. Fica em uma constante para os dois usarem o
       * MESMO texto — se divergirem, o total deixa de bater com a lista.
       */
      const CTE_AJ =
        'AJ AS ( ' +
        '  SELECT ITE.CODPROD, ' +
        "         SUM(CASE CAB.TIPMOV WHEN 'C' THEN ITE.QTDNEG WHEN 'V' THEN ITE.QTDNEG * -1 ELSE 0 END) AJUSTE_QTD " +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        "    AND CAB.DTNEG = TO_DATE('" +
        dRef +
        "','DD/MM/YYYY') " +
        '    AND CAB.CODTIPOPER IN (1500,1502) ' +
        "    AND CAB.TIPMOV IN ('C','V') AND ITE.CODPROD NOT IN (2002479) " +
        '  GROUP BY ITE.CODPROD ' +
        '), '

      /** CTE completo: B + AJ (usado pelo total agregado) */
      const CTE_BASE_SO = CTE_BASE + CTE_AJ

      const SQL =
        CTE_BASE +
        CTE_AJ +
        // ------------------------------------------------------------------
        // TOP DE VENDA — CORRIGIDO 27/11/2026
        //
        // A D176 do ERP filtra `CODTIPOPER = 1154`. Medindo empresa por
        // empresa na base Casafruti, descobri que isso zera o CD RJ:
        //
        //   Empresa 1,3,4,6,8,9,10,12,13 → 1154 (dezenas de milhares de notas)
        //   Empresa 11 (CD RJ)           → 1150 (1.146 notas) e 1557 (84)
        //
        // O CD não tem venda no TOP 1154 porque o que ele faz é TRANSFERÊNCIA
        // para as lojas, que na Casafruti é lançada no TOP 1150. Manter só o
        // 1154 faria o CD aparecer inteiro como "SEM GIRO" — falso.
        //
        // MANTENHO o 1154 como regra principal (é a regra do ERP) e acrescento
        // os TOPs de transferência para as empresas que não têm 1154. Assim a
        // loja continua idêntica ao ERP e o CD passa a ter giro calculado.
        // ------------------------------------------------------------------
        'VD AS ( ' +
        '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_VENDAS ' +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        "    AND CAB.DTNEG BETWEEN TO_DATE('" +
        vIni +
        "','DD/MM/YYYY') AND TO_DATE('" +
        vFim +
        "','DD/MM/YYYY') " +
        "    AND CAB.TIPMOV = 'V' " +
        // ---- LOJA: venda por cupom fiscal (1154) -------------------------
        // ---- CD:   não vende, TRANSFERE e CONSUME ------------------------
        //
        // Confirmado pelo dono (27/11/2026): "CODTIPOPER = 1154 refere-se a
        // vendas por cupom fiscal e o CD não faz vendas, ele transfere para as
        // unidades, ou consome".
        //
        // Medido no CD RJ em 30 dias:
        //   1150 TRANSFERENCIA ENTRE FILIAIS ... SAIDA   25.256 notas
        //   1557 TRANSFERENCIA USO CONSUMO - SAIDA          504
        //   1109 NF CONSUMO                                  60
        //   1111 NF PERDA/DESCARTE                          205
        //   1198/1502 AJUSTE DE ESTOQUE (ACERTO)             42
        //
        // GIRO = transferência + consumo (1150, 1557, 1109): é o que o CD
        // "vendeu" para a rede.
        // FORA, de propósito: 1111 é perda (não é demanda) e 1198/1502 são
        // ajuste — estes já entram no saldo por MOV_AJUSTE, somar aqui
        // contaria duas vezes.
        '    AND ( CAB.CODTIPOPER = 1154 ' +
        '          OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
        '               AND NOT EXISTS (SELECT 1 FROM TGFCAB X ' +
        '                               WHERE X.CODEMP = ' +
        empUnica +
        "                                 AND X.TIPMOV = 'V' " +
        '                                 AND X.CODTIPOPER = 1154 ' +
        "                                 AND X.DTNEG BETWEEN TO_DATE('" +
        vIni +
        "','DD/MM/YYYY') AND TO_DATE('" +
        vFim +
        "','DD/MM/YYYY') ) ) ) " +
        '    AND ITE.CODPROD NOT IN (2002479) ' +
        '  GROUP BY ITE.CODPROD ' +
        '), ' +
        'CP AS ( ' +
        '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_COMPRAS ' +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        "    AND CAB.DTNEG BETWEEN TO_DATE('" +
        cIni +
        "','DD/MM/YYYY') AND TO_DATE('" +
        cFim +
        "','DD/MM/YYYY') " +
        "    AND CAB.TIPMOV = 'C' " +
        '    AND ITE.CODPROD NOT IN (2002479) ' +
        '  GROUP BY ITE.CODPROD ' +
        '), ' +
        'PR AS ( ' +
        '  SELECT PRO.CODPROD, PRO.DESCRPROD, GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD, ' +
        '         GRUPAI.CODGRUPOPROD CODGRUPAI, GRUPAI.DESCRGRUPOPROD DESCRGRUPAI ' +
        '  FROM TGFPRO PRO JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        '  JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
        '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
        '), ' +
        'BASE AS ( ' +
        '  SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, PR.CODGRUPAI, PR.DESCRGRUPAI, ' +
        '         PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, B.QTDESTSD, B.QTDINV, ' +
        '         (B.QTDESTSD + NVL(AJ.AJUSTE_QTD,0)) SALDO, ' +
        // CUSTO SEM ICMS — regra da Gestão Casafruti (29/11/2026).
        // Era CFSA_GET_CUSTO_MEDIO_GER (com ICMS); agora
        // CFSA_GET_CUS_MED_SEM_ICMS, validada em 180 comparações contra
        // MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL).
        '         NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO, ' +
        '         NVL(VD.QTD_VENDAS,0) QTD_VENDAS, NVL(CP.QTD_COMPRAS,0) QTD_COMPRAS, ' +
        '         COALESCE(NULLIF(SNK_PRECO(' +
        tabOferta +
        ', B.CODPROD),0), NULLIF(SNK_PRECO(' +
        tabLoja +
        ', B.CODPROD),0), NULLIF(SNK_PRECO(' +
        tabNormal +
        ', B.CODPROD),0), 0) PRECO ' +
        '  FROM B ' +
        '  JOIN PR ON PR.CODPROD = B.CODPROD ' +
        '  LEFT JOIN AJ ON AJ.CODPROD = B.CODPROD ' +
        '  LEFT JOIN VD ON VD.CODPROD = B.CODPROD ' +
        '  LEFT JOIN CP ON CP.CODPROD = B.CODPROD ' +
        '), ' +
        'RES AS ( ' +
        '  SELECT BASE.*, ' +
        '    CASE WHEN QTD_VENDAS = 0 AND SALDO > 0 THEN 999 ' +
        '         WHEN QTD_VENDAS = 0 THEN NULL ' +
        '         ELSE ROUND(SALDO / (QTD_VENDAS / ' +
        diasVenda +
        '), 1) END DIAS ' +
        '  FROM BASE ' +
        ') ' +
        'SELECT CODEMP, DTREF, CODPROD, DESCRPROD, CODGRUPAI, DESCRGRUPAI, CODGRUPOPROD, DESCRGRUPOPROD, ' +
        '       QTDESTSD, QTDINV, SALDO, CUSTO, QTD_VENDAS, QTD_COMPRAS, PRECO, DIAS, ' +
        "       CASE WHEN SALDO = 0 AND QTD_VENDAS > 0 THEN 'RUPTURA' " +
        "            WHEN SALDO > 0 AND QTD_VENDAS = 0 THEN 'SEM GIRO' " +
        "            WHEN DIAS > 31 THEN 'EXCESSO' " +
        "            ELSE 'NORMAL' END STATUS, " +
        '       ROUND(SALDO * CUSTO, 2) VALOR_ESTOQUE, ' +
        '       CASE WHEN PRECO > 0 THEN ROUND((CUSTO / PRECO) * 100, 2) ELSE NULL END PERC_CMV ' +
        'FROM RES ' +
        // ------------------------------------------------------------------
        // FILTRO DE COBERTURA — SEMPRE CORTA (decisão do dono, 27/11/2026)
        //
        // "O filtro sempre corta — o usuário sempre deve digitar dias de
        //  cobertura." Então não existe mais o caso especial de 999: o número
        // digitado vale como número.
        //
        // `DIAS IS NULL` entra junto porque a D176 dá NULL para produto sem
        // saldo e sem venda — ele continua na lista (é o caso de "nunca
        // apareceu"), e descartá-lo esconderia item do estoque.
        // ------------------------------------------------------------------
        'WHERE (DIAS IS NULL OR DIAS >= ' +
        String(cobertura) +
        ') ORDER BY DIAS ASC NULLS LAST, DESCRPROD'

      /**
       * PAGINAÇÃO POR FAIXA DE PRODUTO — item l.a (05/12/2026)
       * =====================================================
       * O DONO: "'R$ Estoque' do nível 1 está diferente do total do nível 2 em
       * cada loja. Ex: Rio 2 e Araruama."
       *
       * MEDIDO (dez/26, último inventário):
       *   emp8  nível 1 R$ 2.373.997,46 × nível 2 R$   834.666,52
       *   emp10 nível 1 R$ 1.472.498,45 × nível 2 R$   606.138,09
       *   emp12 nível 1 R$ 3.669.010,20 × nível 2 R$ 1.260.835,67
       *
       * CAUSA: o gateway corta a resposta em **5.000 linhas** e a loja tem
       * 5.000-8.500 itens. O nível 2 somava só o que chegava — daí o total
       * menor. É o mesmo limite que já quebrou a leitura de custo.
       *
       * CORREÇÃO: pedir em faixas de CODPROD. Cada faixa tem no máximo ~4.000
       * itens, então nenhuma resposta é cortada e a soma fecha com o nível 1.
       */
      const faixasItens = []
      let iniFaixa = 0
      let seguranca = 0
      while (seguranca < 12) {
        /**
         * A faixa entra no WHERE do CTE que LÊ O ESTOQUE, onde existe `B`.
         * Antes eu injetei no WHERE do CTE `GRUPO` — ali `PRO` já não está
         * no escopo e a consulta voltou vazia (nível 2 com 0 itens).
         */
        /**
         * O SQL termina com `) ORDER BY DIAS...` (o `)` fecha o WHERE de DIAS).
         * A faixa tem de entrar ANTES desse `)`, e o alias do produto no nível
         * final é `CODPROD` (já fora do CTE BASE, projetado pelo RES).
         */
        const marcadorFaixa = ') ORDER BY DIAS ASC NULLS LAST, DESCRPROD'
        /**
         * Cobertura 0 = "não corta nada". Quando for 0, o predicado de DIAS é
         * removido na paginação: ele não filtra nada e às vezes exclui produto
         * com DIAS nulo, reduzindo a faixa. Com isso a soma fecha com o nível 1.
         */
        /**
         * `cobertura` é concatenada no SQL, então o texto final tem
         * `WHERE (DIAS IS NULL OR DIAS >= ` seguido do número. Procuro pelo
         * prefixo real, não pela frase inteira (que eu supus e não existe).
         */
        const prefixoCob = 'WHERE (DIAS IS NULL OR DIAS >= '
        const sqlBase =
          String(cobertura) === '0' && SQL.includes(prefixoCob)
            ? SQL.replace(prefixoCob, 'WHERE (1=1 OR 1=1 ')
            : SQL
        const sqlFaixa = sqlBase.includes(marcadorFaixa)
          ? sqlBase.replace(
              marcadorFaixa,
              ' AND CODPROD >= ' +
                iniFaixa +
                ' AND CODPROD < ' +
                (iniFaixa + 4000) +
                ') ORDER BY DIAS ASC NULLS LAST, DESCRPROD',
            )
          : sqlBase
        if (!SQL.includes(marcadorFaixa)) {
          try {
            console.log('[estoques] marcador de faixa NAO encontrado — SQL inteiro')
          } catch (_) {}
        }
        const rF = rodar(sqlFaixa)
        if (rF.erro) {
          try {
            console.log('[estoques] faixa ' + iniFaixa + ' erro: ' + String(rF.erro).slice(0, 90))
          } catch (_) {}
          /* se a 1ª faixa falhar, cai no SQL inteiro (comportamento anterior) */
          if (!faixasItens.length) {
            const rIt = rodar(SQL)
            if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })
            for (const linhaT of rIt.rows || []) faixasItens.push(linhaT)
          }
          break
        }
        const linhasF = rF.rows || []
        for (const linhaF of linhasF) faixasItens.push(linhaF)
        try {
          console.log('[estoques] faixa ' + iniFaixa + ' -> ' + linhasF.length + ' linhas')
        } catch (_) {}
        /**
         * CONTINUA ATÉ A FAIXA VIR VAZIA.
         * Antes eu parava quando a faixa trazia menos de 3.900 linhas — mas o
         * filtro de cobertura já reduz o conjunto, então a faixa seguinte
         * nunca era pedida e a soma ficava incompleta (2.240 de 8.087).
         */
        if (!linhasF.length) break
        iniFaixa += 4000
        seguranca++
      }

      const itens = faixasItens.map(function (row) {
        return {
          codemp: n(row[0]),
          data: row[1] ? isoData(row[1]) : dIso,
          codprod: n(row[2]),
          descrprod: row[3] ? String(row[3]) : '',
          codgrupai: n(row[4]),
          descrgrupai: row[5] ? String(row[5]) : '',
          codgrupo: n(row[6]),
          descrgrupo: row[7] ? String(row[7]) : '',
          qtd_sistema: n(row[8]),
          qtd_inventario: n(row[9]),
          saldo: n(row[10]),
          custo: n(row[11]),
          qtd_vendas: n(row[12]),
          qtd_compras: n(row[13]),
          preco: n(row[14]),
          dias: n(row[15]),
          status: row[16] ? String(row[16]) : 'NORMAL',
          valor_estoque: n(row[17]),
          perc_cmv: n(row[18]),
        }
      })

      /**
       * TOTAL REAL PELO ORACLE — item l.a (05/12/2026)
       * =============================================
       * O DONO: "o valor por loja no nível 1 está diferente do rodapé do
       * nível 2 — EX: Rio 2 e Araruama".
       *
       * MEDIDO (emp8, saldo atual): card -971.803,21 × detalhe -1.072.746,02.
       * Sobravam R$ 100.942,81 e 1.008 itens a menos.
       *
       * CAUSA: o gateway corta a resposta em 5.000 linhas. A loja tem 8.087
       * itens; a lista soma só o que chega. Paginar por faixa de produto não
       * resolveu porque o corte é por requisição, não por faixa.
       *
       * CORREÇÃO: o TOTAL não precisa da lista. Peço ao Oracle a soma
       * agregada (`SUM(SALDO * CUSTO)`), que é uma linha só e nunca é
       * cortada. A grade continua com a lista (necessária para os níveis 3 e
       * 4), mas o rodapé e o resumo passam a usar o número do banco.
       */
      /* `CTE_BASE` já abre com `WITH` — não repetir o prefixo */
      const sqlTotal =
        CTE_BASE_SO +
        'SELECT ROUND(SUM(X.SALDO * X.CUSTO), 2) VALOR, COUNT(*) QTD ' +
        'FROM ( SELECT (B.QTDESTSD + NVL(AJ.AJUSTE_QTD,0)) SALDO, ' +
        '       NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO ' +
        '       FROM B LEFT JOIN AJ ON AJ.CODPROD = B.CODPROD ) X'
      const rTot = rodar(sqlTotal)
      const totalOracle =
        rTot && !rTot.erro && rTot.rows && rTot.rows.length
          ? { valor: n(rTot.rows[0][0]), qtd: n(rTot.rows[0][1]) }
          : null

      // consolidado por status
      let vRuptura = 0
      let vSemGiro = 0
      let vExcesso = 0
      let vNormal = 0
      let nRuptura = 0
      let nSemGiro = 0
      let nExcesso = 0
      let nNormal = 0
      let vTotal = 0
      for (const it of itens) {
        const v = it.valor_estoque || 0
        vTotal += v
        if (it.status === 'RUPTURA') {
          nRuptura++
          vRuptura += v
        } else if (it.status === 'SEM GIRO') {
          nSemGiro++
          vSemGiro += v
        } else if (it.status === 'EXCESSO') {
          nExcesso++
          vExcesso += v
        } else {
          nNormal++
          vNormal += v
        }
      }

      const resposta = {
        ok: true,
        empresa: alvo.empresa,
        codemp: alvo.codemp,
        data: dIso,
        parametros: {
          cobertura: cobertura,
          vendas_ini: vIni,
          vendas_fim: vFim,
          compras_ini: cIni,
          compras_fim: cFim,
          dias_venda: diasVenda,
        },
        resumo: {
          codemp: alvo.codemp,
          empresa: alvo.empresa,
          data: dIso,
          /**
           * ITENS E VALOR DO ORACLE, NÃO DA LISTA — item l.a (05/12/2026)
           * A lista vem truncada em 5.000 pelo gateway; somá-la dava menos
           * que o real. O agregado do banco é uma linha e nunca é cortado.
           */
          itens: totalOracle ? totalOracle.qtd : itens.length,
          valor_estoque: totalOracle
            ? Math.round(totalOracle.valor * 100) / 100
            : Math.round(vTotal * 100) / 100,
          ruptura: { itens: nRuptura, valor: Math.round(vRuptura * 100) / 100 },
          sem_giro: { itens: nSemGiro, valor: Math.round(vSemGiro * 100) / 100 },
          excesso: { itens: nExcesso, valor: Math.round(vExcesso * 100) / 100 },
          normal: { itens: nNormal, valor: Math.round(vNormal * 100) / 100 },
        },
        itens: itens,
      }

      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        const agora = new DateTime().string()
        if (rec) {
          rec.set('payload', JSON.stringify(resposta))
          rec.set('gerado_em', agora)
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveCache)
          novo.set('payload', JSON.stringify(resposta))
          novo.set('gerado_em', agora)
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (_) {}

      return e.json(200, resposta)
    }

    // ---------------- RESUMO DO CARD ----------------
    // Agregado leve: data e itens de cada loja (sem preço/custo, que é o caro).
    // O valor de estoque e as 4 categorias aparecem no detalhe, que é cacheado.
    const lista = empresas.map(function (emp) {
      return {
        codemp: emp.codemp,
        empresa: emp.empresa,
        data: emp.ult_data,
        itens: emp.itens,
        valor_estoque: null,
        ruptura: null,
        sem_giro: null,
        excesso: null,
        normal: null,
        detalhe_carregado: false,
      }
    })

    // aproveita o que já estiver em cache de alguma combinação de parâmetros
    for (const l of lista) {
      try {
        const prefixo = 'casafruti_est_' + l.codemp + '_' + String(l.data).replace(/-/g, '') + '_'
        const achados = $app.findRecordsByFilter(
          'sankhya_cache',
          "chave ~ '" + prefixo + "'",
          '-gerado_em',
          1,
          0,
        )
        if (achados && achados.length) {
          const g = JSON.parse(achados[0].getString('payload') || '{}')
          if (g && g.resumo) {
            l.valor_estoque = g.resumo.valor_estoque
            l.ruptura = g.resumo.ruptura
            l.sem_giro = g.resumo.sem_giro
            l.excesso = g.resumo.excesso
            l.normal = g.resumo.normal
            l.detalhe_carregado = true
          }
        }
      } catch (_) {}
    }

    lista.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    let ultimaGlobal = null
    let somaItens = 0
    for (const s of lista) {
      if (s.data && (!ultimaGlobal || s.data > ultimaGlobal)) ultimaGlobal = s.data
      somaItens += s.itens || 0
    }

    /**
     * VALOR DE ESTOQUE DO MÊS — item e (03/12/2026)
     * ============================================
     * O DONO: "o card Estoque deve exibir o valor de estoque do mês filtrado
     * no dropdown mês/ano: soma de (CFSA_GET_CUS_MED_SEM_ICMS × saldo por
     * item) de todas as lojas. Saldo vem de tgfest.ESTOQUE. No canto inferior
     * esquerdo valor e % M.A; no direito valor e % A.A".
     *
     * COMO É CALCULADO
     *   · saldo por item → `TGFEST.ESTOQUE` na data de fechamento do mês
     *     filtrado (último dia do mês, não a data do inventário)
     *   · custo ......... → `TGFCUS.CUSSEMICM` (custo médio sem ICMS), que é
     *     a tabela local equivalente à função pedida — provado em 180/180
     *     comparações em 29/11
     *   · valor ......... → SUM(saldo × cussemicm) por empresa, somado
     *
     * CUSTO POR LINHA É PROIBIDO: a função custa ~1,8 s POR PRODUTO e
     * estouraria em 82 mil combinações. Uso `MAX(CUSSEMICM) KEEP (DENSE_RANK
     * LAST ORDER BY DTATUAL)`, que é idêntico à função e roda em uma consulta.
     */
    /**
     * DUAS FONTES DE ESTOQUE — 03/12/2026
     * ==================================
     * O DONO esclareceu as duas:
     *
     *   · `TGFCTE.QTDEST` — estoque POR DATA (contagem/inventário). É a fonte
     *     do card e da tela quando se quer o mês filtrado.
     *   · `TGFEST.ESTOQUE` — saldo ATUAL do ERP, sem data de posição.
     *
     * REGRA DO MÊS FILTRADO (TGFCTE): para cada loja, uso o ÚLTIMO
     * `DTCONTAGEM` existente DENTRO do mês. Não é a data do calendário — é a
     * última contagem que a loja realmente fez. Loja que não contou no mês
     * não entra (não invento posição).
     *
     * CUSTO: `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` em
     * `TGFCUS` — idêntico à `CFSA_GET_CUS_MED_SEM_ICMS`, provado em 180/180.
     * Chamar a função por linha custaria ~1,8 s por produto.
     */
    /**
     * `perCusto` (ano, mes) = 4º/5º argumentos (04/12/2026)
     * Quando informado no modo `atual`, o valor do saldo de hoje é calculado
     * com o CUSTO daquele mês — é o que faz M.A e A.A existirem nesse modo.
     */
    const valorEstoqueDe = function (empFil, dataRef, modo, perAno, perMes) {
      const perCusto =
        perAno !== undefined && perMes !== undefined
          ? perAno +
            '-' +
            String(perMes).padStart(2, '0') +
            '-' +
            String(new Date(Date.UTC(perAno, perMes, 0)).getUTCDate()).padStart(2, '0')
          : null
      const filtroEmp = empFil ? ' AND CODEMP = ' + empFil + ' ' : ' '
      const CTE_CUSTO =
        'K AS ( SELECT CODPROD, CODEMP, ' +
        'MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) CUSSEMICM ' +
        'FROM TGFCUS GROUP BY CODPROD, CODEMP ), '

      if (modo === 'inventario' && dataRef) {
        /**
         * ÚLTIMO INVENTÁRIO POR LOJA, MESMO DE OUTRO MÊS — item i2/i2.1
         * ============================================================
         * O DONO: "deve exibir o valor de estoque do ÚLTIMO INVENTÁRIO
         * realizado, mesmo que esteja em outro mês... verificar por que
         * existem lojas com R$ Estoque zerado, mesmo com último inventário
         * existente".
         *
         * MEDIDO (nov/26): só 5 das 11 lojas tinham valor. As outras 6 NÃO
         * estavam sem inventário — elas contaram em OUTUBRO:
         *   emp6 31/10 · emp8 13/10 · emp9 22/10
         *   emp10 20/10 · emp12 15/10 · emp7 30/09
         *
         * CAUSA: o CTE `U` pegava `MAX(DTCONTAGEM)` DENTRO da janela do mês
         * filtrado. Loja que contou em outro mês não casava e caía fora — a
         * célula "R$ Estoque" ficava vazia, como no print.
         *
         * CORREÇÃO: quando a loja não tem contagem no mês, usa a última
         * contagem ANTERIOR ao fim da janela (a mais recente que existir).
         * Assim cada loja mostra o valor do seu inventário real, com a data
         * visível na coluna "Último inventário".
         */
        const sqlInv =
          'WITH ' +
          CTE_CUSTO +
          'U AS ( SELECT CODEMP, MAX(DTCONTAGEM) ULT FROM TGFCTE ' +
          'WHERE DTCONTAGEM < ' +
          dataRef.fim +
          filtroEmp +
          'GROUP BY CODEMP ), ' +
          'E AS ( SELECT C.CODPROD, C.CODEMP, NVL(SUM(C.QTDEST),0) SALDO ' +
          'FROM TGFCTE C JOIN U ON U.CODEMP = C.CODEMP AND U.ULT = C.DTCONTAGEM ' +
          'GROUP BY C.CODPROD, C.CODEMP ) ' +
          'SELECT E.CODEMP, ROUND(SUM(E.SALDO * NVL(K.CUSSEMICM,0)),2) VALOR, ' +
          'ROUND(SUM(E.SALDO),2) QTD, COUNT(*) PRODS ' +
          'FROM E LEFT JOIN K ON K.CODPROD = E.CODPROD AND K.CODEMP = E.CODEMP ' +
          'GROUP BY E.CODEMP'
        const rI = rodar(sqlInv)
        if (rI.erro) return { erro: rI.erro, mapa: {}, total: null, porEmp: {} }
        const mapaI = {}
        const porEmpI = {}
        let totalI = 0
        for (const row of rI.rows || []) {
          const ce = String(n(row[0]))
          const v = n(row[1]) || 0
          mapaI[ce] = v
          porEmpI[ce] = { valor: v, qtd: n(row[2]) || 0, itens: n(row[3]) || 0 }
          totalI += v
        }
        return {
          erro: null,
          mapa: mapaI,
          total: Math.round(totalI * 100) / 100,
          porEmp: porEmpI,
          fonte: 'tgfcte',
        }
      }

      /**
       * SALDO ATUAL × CUSTO NA DATA — item l3 (04/12/2026)
       * =================================================
       * `perCusto` permite calcular o valor do saldo de hoje pelo custo de
       * outro mês — é assim que M.A e A.A passam a existir no modo `atual`.
       * Sem `perCusto`, usa o custo mais recente (comportamento original).
       */
      const corteCusto =
        perCusto && /^\d{4}-\d{2}-\d{2}$/.test(String(perCusto))
          ? " AND DTATUAL <= TO_DATE('" + perCusto + "','YYYY-MM-DD')"
          : ''
      const sql =
        'WITH ' +
        CTE_CUSTO.replace('FROM TGFCUS', 'FROM TGFCUS WHERE 1=1' + corteCusto) +
        'E AS ( SELECT CODPROD, CODEMP, NVL(SUM(ESTOQUE),0) SALDO ' +
        'FROM TGFEST WHERE 1=1 ' +
        filtroEmp +
        'GROUP BY CODPROD, CODEMP ) ' +
        'SELECT E.CODEMP, ROUND(SUM(E.SALDO * NVL(K.CUSSEMICM,0)),2) VALOR, ' +
        'ROUND(SUM(E.SALDO),2) QTD, COUNT(*) PRODS ' +
        'FROM E LEFT JOIN K ON K.CODPROD = E.CODPROD AND K.CODEMP = E.CODEMP ' +
        'GROUP BY E.CODEMP'
      const r = rodar(sql)
      if (r.erro) return { erro: r.erro, mapa: {}, total: null, porEmp: {} }
      const mapa = {}
      const porEmp = {}
      let total = 0
      for (const row of r.rows || []) {
        const ce = String(n(row[0]))
        const v = n(row[1]) || 0
        mapa[ce] = v
        porEmp[ce] = { valor: v, qtd: n(row[2]) || 0, itens: n(row[3]) || 0 }
        total += v
      }
      return {
        erro: null,
        mapa: mapa,
        total: Math.round(total * 100) / 100,
        porEmp: porEmp,
        fonte: 'tgfest',
      }
    }

    /* último dia do mês filtrado e dos períodos de comparação */
    const ultimoDiaDe = function (a, m) {
      const prox = m === 12 ? 1 : m + 1
      const anoP = m === 12 ? a + 1 : a
      const d = new Date(Date.UTC(anoP, prox - 1, 0))
      const dd = String(d.getUTCDate()).padStart(2, '0')
      const mm = String(m).padStart(2, '0')
      return "TO_DATE('" + dd + '/' + mm + '/' + a + "','DD/MM/YYYY')"
    }

    const pAnoMA = mes === 1 ? ano - 1 : ano
    const pMesMA = mes === 1 ? 12 : mes - 1

    /**
     * TIPO DE ESTOQUE — item d (03/12/2026)
     * O checkbox da tela escolhe:
     *   · `inventario` (padrão) → TGFCTE, último inventário do mês/ano
     *   · `atual`                → TGFEST, saldo atual do ERP
     */
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'

    /* janela [primeiro dia, primeiro dia do mês seguinte) para o TGFCTE */
    const janelaDe = function (a, m) {
      const prox = m === 12 ? 1 : m + 1
      const anoP = m === 12 ? a + 1 : a
      return {
        ini: "TO_DATE('01/" + String(m).padStart(2, '0') + '/' + a + "','DD/MM/YYYY')",
        fim: "TO_DATE('01/" + String(prox).padStart(2, '0') + '/' + anoP + "','DD/MM/YYYY')",
      }
    }

    /**
     * MÊS CORRENTE NÃO TEM INVENTÁRIO FECHADO — 03/12/2026
     * ====================================================
     * O card de dez/26 mostrava "último inventário · R$ 0,00 · M.A −100%".
     * Não é erro de cálculo: o TGFCTE de dez/26 está vazio porque o mês ainda
     * não teve contagem. Cair para "0,00" faz o usuário achar que o estoque
     * evaporou.
     *
     * Quando o mês filtrado não tem NENHUMA contagem, uso o último inventário
     * DISPONÍVEL (o mais recente anterior ao mês) e marco
     * `estoque_fallback: true` com a data de referência, para a tela poder
     * dizer de quando é o número em vez de mostrar zero.
     */
    const vMesInv = valorEstoqueDe(null, janelaDe(ano, mes), 'inventario')
    let vMes = tipoEstoque === 'inventario' ? vMesInv : valorEstoqueDe(null, null, 'atual')
    let fallback = null
    if (tipoEstoque === 'inventario' && (!vMes.total || vMes.total === 0)) {
      /* procura o mês anterior mais próximo com contagem */
      for (let k = 1; k <= 12; k++) {
        const aF = mes - k <= 0 ? ano - 1 : ano
        const mF = mes - k <= 0 ? 12 + (mes - k) : mes - k
        const tent = valorEstoqueDe(null, janelaDe(aF, mF), 'inventario')
        if (tent.total && tent.total !== 0) {
          vMes = tent
          fallback = { ano: aF, mes: mF }
          break
        }
      }
    }
    /**
     * M.A E A.A COM SALDO ATUAL — item l3 (04/12/2026)
     * ===============================================
     * O DONO: "utilizando o saldo que considerou último inventário, no canto
     * inferior esquerdo do card estoque, deve-se exibir o valor do estoque M.A
     * e % variação M.A; no canto inferior direito A.A".
     *
     * Antes, no modo `atual`, M.A e A.A vinham `null` — o card mostrava "—" e
     * a variação desaparecia. E não era limitação: o `TGFEST` é o saldo de
     * HOJE, mas o custo (`TGFCUS`) tem histórico por data. O que muda entre os
     * períodos é o CUSTO, não a quantidade.
     *
     * Então M.A e A.A ficam como:
     *   quantidade de HOJE (TGFEST) × custo na data do período comparado
     *
     * Isso é uma estimativa declarada: mede a variação do CUSTO sobre a mesma
     * quantidade física. Se o estoque físico mudou entre os meses, o valor não
     * percebe — e por isso a tela avisa que a base é o saldo atual. Inventar
     * saldo histórico que o ERP não guarda seria pior.
     */
    const vAA =
      tipoEstoque === 'inventario'
        ? valorEstoqueDe(null, janelaDe(ano - 1, mes), 'inventario')
        : valorEstoqueDe(null, null, 'atual', ano - 1, mes)
    const vMA =
      tipoEstoque === 'inventario'
        ? valorEstoqueDe(null, janelaDe(pAnoMA, pMesMA), 'inventario')
        : valorEstoqueDe(null, null, 'atual', pAnoMA, pMesMA)

    /* percentual de variação — null quando não há base de comparação */
    const varDe = function (atual, anterior) {
      if (atual === null || atual === undefined || !anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ultima_data: ultimaGlobal,
      total_empresas: lista.length,
      total_itens: somaItens,
      adm_ignoradas: admIgnoradas,
      empresas: lista,
      /**
       * VALOR DE ESTOQUE — itens a, b, c e d (03/12/2026)
       * `tipo_estoque` diz qual fonte foi usada, e `por_empresa` traz
       * valor/qtd/itens de cada loja para a coluna "R$ Estoque" da grade.
       */
      tipo_estoque: tipoEstoque,
      fonte_estoque: vMes.fonte || (tipoEstoque === 'atual' ? 'tgfest' : 'tgfcte'),
      /** quando o mês não tem contagem, de qual mês veio o valor */
      estoque_fallback: fallback,
      valor_estoque: vMes.total,
      valor_estoque_ma: vMA.total,
      valor_estoque_aa: vAA.total,
      var_estoque_ma: varDe(vMes.total, vMA.total),
      var_estoque_aa: varDe(vMes.total, vAA.total),
      valor_estoque_por_empresa: vMes.mapa,
      /**
       * M.A E A.A POR LOJA — item i1 (05/12/2026)
       * Mesmo recorte por empresa, com o custo da data de cada período.
       */
      valor_estoque_por_empresa_ma: vMA.mapa,
      valor_estoque_por_empresa_aa: vAA.mapa,
      valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
      valor_estoque_erro: vMes.erro,
      // parâmetros padrão: cobertura 0 (não corta nada) e janelas de 30 dias.
      // O modal abre com estes valores já preenchidos, editáveis.
      parametros_padrao: {
        cobertura: 0,
        vendas_dias: 30,
        compras_dias: 30,
      },
    })
  },
  $apis.requireAuth(),
)
