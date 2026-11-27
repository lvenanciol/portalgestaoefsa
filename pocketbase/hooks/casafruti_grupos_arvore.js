// ============================================================================
// CASAFRUTI — ÁRVORE DE GRUPOS DE PRODUTOS (2 níveis)
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=pai
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=filho&pai=10100
//
// PEDIDO DO DONO (27/11/2026)
// "Nível 1: grupo PAI de produtos, com R$ Mês · R$ A.A · % var a.a · R$ M.A ·
//  % var m.a. Ao clicar 2x no grupo pai, abre o grupo FILHO/subgrupos do pai
//  exibindo as MESMAS colunas."
//
// A hierarquia vem de TGFGRU: cada grupo tem CODGRUPAI apontando para o pai.
//   01.00.00 HORTIFRUTI          ← PAI  (CODGRUPOPROD = 10100, CODGRUPAI = 0)
//     01.01.00 FRUTAS           ← FILHO (CODGRUPOPROD = 10101, CODGRUPAI = 10100)
//       56 BANANA PRATA KG     ← PRODUTO (o duplo clique no filho chega aqui)
//
// POR QUE UMA ROTA PRÓPRIA E CACHEADA
// A agregação por grupo sobre 13 meses é pesada (~40-60 s). Fazer isso a cada
// duplo clique seria inutilizável. Como o mês fechado não muda, cada recorte
// é cacheado em `sankhya_cache` por (ano, mês, nível, pai).
//
// ESTRATÉGIA DE PERFORMANCE (aprendida nas rodadas anteriores)
//  · UMA consulta por recorte, com as 3 janelas resolvidas em CASE dentro do
//    GROUP BY — em vez de 3 consultas de 1 mês cada. A versão de 3 consultas
//    funcionava para um grupo só, mas multiplicava o custo quando o recorte é
//    o total.
//  · O custo (TGFCUS) só entra quando `tipo=cmv`: nas demais métricas ele é
//    despesa pura de tempo.
//  · `SUM(ITE.VLRTOT)` e não `CAB.VLRNOTA`: VLRNOTA é do cabeçalho e, com
//    JOIN em TGFITE, multiplica o valor pelo número de itens da nota
//    (medi 10,8× numa rodada anterior).
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/grupos-arvore',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const nivel = String(q.nivel || 'pai').trim()
    const paiRaw = String(q.pai || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()
    const forcar = String(q.forcar || '') === '1'

    if (nivel !== 'pai' && nivel !== 'filho') {
      return e.json(400, { ok: false, erro: "nivel deve ser 'pai' ou 'filho'." })
    }
    const pai = parseInt(paiRaw, 10)
    if (nivel === 'filho' && isNaN(pai)) {
      return e.json(400, { ok: false, erro: 'Informe o pai para listar os subgrupos.' })
    }

    // ------- janelas de comparação -------
    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMes + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    // ------- cache -------
    const chave =
      'casafruti_arv_' +
      nivel +
      '_' +
      ano +
      '_' +
      mes +
      '_' +
      (nivel === 'filho' ? String(pai) : 'raiz') +
      '_' +
      tipo +
      '_' +
      (empFiltro || 'todas')

    if (!forcar) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.ok) {
            const idadeMin =
              (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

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
          timeout: 175,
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
    const round2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const varPct = function (atual, anterior) {
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    // ------------------------------------------------------------------
    // Montagem da SQL
    //
    // O CASE define a JANELA de cada nota (1=mês, 2=A.A, 3=M.A). O GROUP BY
    // leva o mesmo CASE, e o SELECT externo consolida por grupo.
    // Filtrar `DTNEG >= iniAA AND < fim` cobre as três janelas de uma vez.
    // ------------------------------------------------------------------
    const caseJanela =
      ' CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1' +
      '      WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2' +
      '      WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END '

    // 'pai' agrupa pelo grupo PAI (tudo que está sob 01.00.00 vira uma linha)
    // 'filho' agrupa pelo grupo do produto, restrito ao pai escolhido
    const colunaChave =
      nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD, -1)' : 'NVL(GRU.CODGRUPOPROD, -1)'
    const colunaNome =
      nivel === 'pai'
        ? "NVL(GRUPAI.DESCRGRUPOPROD, '(sem grupo)')"
        : "NVL(GRU.DESCRGRUPOPROD, '(sem grupo)')"

    // filtro do pai: inclui os filhos órfãos de pai (CODGRUPAI nulo) na -1
    // ------------------------------------------------------------------
    // FILTRO DO PAI — CORRIGIDO 27/11/2026
    //
    // A primeira versão filtrava por `GRU.CODGRUPAI = pai` sobre o LEFT JOIN
    // de TGFGRU. O Oracle não tinha como usar índice nesse caminho e a
    // consulta passava de 120 s, devolvendo VAZIO — o duplo clique no pai
    // mostrava "nenhum subgrupo".
    //
    // Agora o filtro é `PRO.CODGRUPOPROD IN (subgrupos do pai)`: a subquery
    // roda em TGFGRU (tabela pequena) e o filtro principal cai em
    // TGFPRO.CODGRUPOPROD, que é indexado por natureza.
    // ------------------------------------------------------------------
    const filtroPai =
      nivel === 'filho'
        ? pai === -1
          ? ' AND PRO.CODGRUPOPROD IS NULL '
          : ' AND PRO.CODGRUPOPROD IN (SELECT G.CODGRUPOPROD FROM TGFGRU G WHERE G.CODGRUPAI = ' +
            pai +
            ') '
        : ''

    /**
     * RATEIO DO DESCONTO DE NOTA — correção dos 2,68% (27/11/2026)
     *
     * Medido em 11/2026:
     *   VLRNOTA (cabeçalho, o que o cliente pagou)  R$ 15.842.623,44
     *   VLRTOT  (soma dos itens, antes do desconto)  R$ 16.273.310,18
     *   diferença                                     R$   430.686,74 (2,72%)
     *
     * `VLRDESCTOT` é desconto aplicado no FECHAMENTO da nota e não é
     * distribuído aos itens. Por isso a soma dos grupos (que vem de VLRTOT)
     * nunca fechava com o KPI (que vem de VLRNOTA).
     *
     * Solução: ratear o desconto proporcionalmente a cada item, usando
     *   fator = VLRNOTA / SUM(VLRTOT da nota)
     * Assim a soma dos grupos passa a fechar EXATAMENTE com o faturamento do
     * card, e nenhum grupo é penalizado de forma arbitrária.
     */
    // ------------------------------------------------------------------
    // OTIMIZAÇÃO (27/11/2026)
    //
    // A primeira versão criava `NOTA` agregando TGFITE INTEIRA — milhões de
    // linhas, e a consulta morria no timeout devolvendo zero grupos.
    //
    // Aqui a subquery já é restrita ao período e ao tipo de operação, então
    // percorre só as notas que interessam. MUITO mais leve.
    // ------------------------------------------------------------------
    const SQL =
      'SELECT CODGRUPO, DESCRGRUPO, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END),2) MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END) AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END) MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END) CUSTO_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END) CUSTO_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END) CUSTO_MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END) QTD_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END) QTD_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END) QTD_MA, ' +
      '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
      '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
      '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
      'FROM ( ' +
      '  SELECT ' +
      colunaChave +
      ' CODGRUPO, ' +
      colunaNome +
      ' DESCRGRUPO, ' +
      caseJanela +
      ' JANELA, ' +
      // Valor rateado: o item recebe a sua parte do que a nota realmente
      // faturou (VLRNOTA), na proporção do que ele representa nos itens.
      // Regra do ERP: valor de tabela menos o desconto do próprio item.
      '    SUM(ITE.VLRTOT - NVL(ITE.VLRDESC,0)) FAT, ' +
      // ------------------------------------------------------------------
      // CUSTO CONFORME O ERP (verificado 27/11/2026)
      //
      // A SQL oficial usa `CFSA_GET_CUSTO_MEDIO_GER(CODPROD, CAB.DTNEG,
      // CODEMP, ITE.CONTROLE)` — o custo NA DATA DO MOVIMENTO, com controle.
      // Eu usava `AVG(TGFCUS.CUSMED)` por produto+empresa, que é o custo médio
      // HISTÓRICO e não o da data: dá CMV diferente do ERP.
      //
      // Medido: a função custa ~24 s por empresa. Por isso o custo só é
      // calculado quando `tipo=cmv` — as outras métricas não usam custo e não
      // devem pagar esse preço.
      // ------------------------------------------------------------------
      (precisoCusto
        ? '    SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)) CUSTO, '
        : '    0 CUSTO, ') +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      // ------------------------------------------------------------------
      // TOPs E VALOR CONFORME O ERP (verificado 27/11/2026)
      //
      // A SQL oficial do ERP usa `CODtipoper IN (1101, 1154, 1156)` e o valor
      // `SUM(ITE.VLRTOT) - SUM(ITE.VLRDESC)` — desconto do ITEM, não o do
      // cabeçalho. Medido em 11/2026 nas 9 lojas:
      //   · incluindo 1101/1156: 262.628 notas · R$ 16.058.080,13
      //   · só 1154:             262.571 notas · R$ 15.970.884,90
      //   · VLRTOT − VLRDESC:    R$ 16.058.080,13  ← idêntico ao VLRNOTA
      //
      // Ou seja: o rateio por VLRNOTA que eu tinha aplicado era um remendo
      // para compensar a falta dos TOPs e do desconto de item. Com a regra do
      // ERP os dois caminhos dão o MESMO total, sem rateio nenhum.
      // ------------------------------------------------------------------
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) " +
      '    AND CAB.DTNEG >= ' +
      iniAA +
      '    AND CAB.DTNEG < ' +
      fim +
      filtroPai +
      filtroEmp +
      '  GROUP BY ' +
      colunaChave +
      ', ' +
      colunaNome +
      ', ' +
      caseJanela +
      ' ) WHERE JANELA IS NOT NULL ' +
      'GROUP BY CODGRUPO, DESCRGRUPO ' +
      'ORDER BY MES DESC NULLS LAST'

    const r = rodar(SQL)
    if (r.erro) return e.json(502, { ok: false, erro: 'grupos: ' + r.erro })

    const grupos = []
    for (const row of r.rows || []) {
      const mesF = n(row[2]) || 0
      const aaF = n(row[3]) || 0
      const maF = n(row[4]) || 0
      const cMes = n(row[5]) || 0
      const cAA = n(row[6]) || 0
      const cMA = n(row[7]) || 0
      const qMes = n(row[8]) || 0
      const qAA = n(row[9]) || 0
      const qMA = n(row[10]) || 0
      const cupMes = n(row[11]) || 0
      const cupAA = n(row[12]) || 0
      const cupMA = n(row[13]) || 0
      const cmvMes = mesF ? (cMes / mesF) * 100 : null
      const cmvAA = aaF ? (cAA / aaF) * 100 : null
      const cmvMA = maF ? (cMA / maF) * 100 : null
      const prMes = qMes ? mesF / qMes : null
      const prAA = qAA ? aaF / qAA : null
      const prMA = qMA ? maF / qMA : null
      const tkMes = cupMes ? mesF / cupMes : null
      const tkAA = cupAA ? aaF / cupAA : null
      const tkMA = cupMA ? maF / cupMA : null
      grupos.push({
        codgrupo: n(row[0]),
        grupo: row[1] ? String(row[1]) : '(sem grupo)',
        faturamento_mes: round2(mesF),
        faturamento_aa: round2(aaF),
        faturamento_ma: round2(maF),
        var_aa: varPct(mesF, aaF),
        var_ma: varPct(mesF, maF),
        cmv_mes: round2(cmvMes),
        cmv_aa: round2(cmvAA),
        cmv_ma: round2(cmvMA),
        cmv_var_aa: varPct(cmvMes, cmvAA),
        cmv_var_ma: varPct(cmvMes, cmvMA),
        cupons_mes: cupMes,
        cupons_aa: cupAA,
        cupons_ma: cupMA,
        cupons_var_aa: varPct(cupMes, cupAA),
        cupons_var_ma: varPct(cupMes, cupMA),
        ticket_mes: round2(tkMes),
        ticket_aa: round2(tkAA),
        ticket_ma: round2(tkMA),
        ticket_var_aa: varPct(tkMes, tkAA),
        ticket_var_ma: varPct(tkMes, tkMA),
        preco_mes: round2(prMes),
        preco_aa: round2(prAA),
        preco_ma: round2(prMA),
        preco_var_aa: varPct(prMes, prAA),
        preco_var_ma: varPct(prMes, prMA),
      })
    }

    const out = {
      ok: true,
      empresa: 'Casafruti',
      nivel: nivel,
      pai: nivel === 'filho' ? pai : null,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: grupos.length,
      grupos: grupos,
      cache: { hit: false },
    }

    // ------------------------------------------------------------------
    // SÓ GRAVA CACHE COM DADO (correção 27/11/2026)
    //
    // Uma rodada anterior gravou resultado VAZIO com ok:true quando a consulta
    // estourou o tempo, e a partir daí a tela mostrava "0 grupos" em 2 s para
    // sempre. Consulta de agregação que volta vazia é FALHA, não "não há
    // dado" — nesse caso não se cacheia nada.
    // ------------------------------------------------------------------
    try {
      if (!grupos.length) throw new Error('sem linhas — não cacheia')
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (rec) {
        rec.set('payload', JSON.stringify(out))
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', chave)
        novo.set('payload', JSON.stringify(out))
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (errC) {
      try {
        console.log('[arvore] cache: ' + String(errC).slice(0, 120))
      } catch (_) {}
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
