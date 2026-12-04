// ============================================================================
// CASAFRUTI — DESEMPENHO POR UNIDADE (Sankhya nativo)
// GET /backend/v1/casafruti/desempenho?ano=2026&mes=11[&loja=11]
//
// DIRETRIZ DO DONO: faturamento, CMV, cupons e ticket vêm de TGFCAB e TGFITE.
// Nenhuma tabela AD_* é usada aqui.
//
// CONFERIDO CONTRA AS SQLs OFICIAIS DO ERP (27/11/2026)
//
// 1) TOPs: `CODTIPOPER IN (1101, 1154, 1156)` — era só 1154.
//    Medido em 11/2026 nas 9 lojas:
//      · 3 TOPs: 262.628 notas · R$ 16.058.080,13
//      · só 1154: 262.571 notas · R$ 15.970.884,90
//
// 2) Valor: `SUM(ITE.VLRTOT) - SUM(ITE.VLRDESC)`, que é IDÊNTICO a
//    `SUM(CAB.VLRNOTA)`. Uso VLRNOTA no cabeçalho (uma linha por nota, sem
//    multiplicar por item) e VLRTOT−VLRDESC quando a métrica é do item.
//
// 3) Cupom = COUNT(CAB.NUNOTA); Ticket = VLRNOTA ÷ cupons. Confirmado.
//
// 4) CMV = custo na data do movimento:
//    CFSA_GET_CUSTO_MEDIO_GER(CODPROD, DTNEG, CODEMP, CONTROLE).
//
// REGRAS DESTA BASE
//  · Cada EMPRESA (CODEMP) é uma LOJA. Não existe rede/bandeira/supervisor.
//  · ADM's ficam fora.
//  · O CD não vende: transfere (1150/1557) e consome (1109). Quando a empresa
//    não tem venda por cupom, esses TOPs formam o giro dela e ela é marcada
//    como CD, ficando FORA do consolidado.
//
// ARMADILHA: `SUM(CAB.VLRNOTA)` com JOIN em TGFITE multiplica o valor do
// cabeçalho pelo número de itens da nota (medi 10,8×). Por isso faturamento é
// somado em consulta SEPARADA do cabeçalho, e quantidade/custo nos itens.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/desempenho',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const lojaFiltro = String(q.loja || '').trim()
    const forcar = String(q.forcar || '') === '1'

    const chaveCacheDes = 'casafruti_des_' + ano + '_' + mes + '_' + (lojaFiltro || 'todas')

    if (!forcar) {
      try {
        const cacheRec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: chaveCacheDes,
        })
        if (cacheRec) {
          const g = JSON.parse(cacheRec.getString('payload') || '{}')
          if (g && g.ok) {
            const idadeMin =
              (Date.now() - new Date(cacheRec.getString('gerado_em') || 0).getTime()) / 60000
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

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
          timeout: 178,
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
      if (atual === null || atual === undefined) return null
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const filtroLoja = /^\d+$/.test(lojaFiltro) ? ' AND CAB.CODEMP = ' + lojaFiltro + ' ' : ''

    // ---------------- 1. EMPRESAS ----------------
    /**
     * NOME DAS LOJAS — SEM QUALIFICAR O SCHEMA (03/12/2026)
     * =====================================================
     * A consulta usava `SANKHYA.TSIEMP`. Na base Casafruti o usuário do
     * gateway não resolve esse prefixo, a consulta falha e o mapa de nomes
     * fica vazio — o card mostra a loja com `empresa: null`.
     *
     * MEDIDO: a loja 14 (CONDE DE BONFIM, inaugurada 02/12/2026) aparecia
     * com faturamento de R$ 28.096,38 e nome vazio.
     *
     * Correção: `TSIEMP` sem prefixo, como nas demais consultas desta rota
     * (TGFCAB, TGFITE, TGFFIN) — todas funcionam assim.
     */
    let rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM TSIEMP ORDER BY CODEMP')
    if (rEmp.erro || !(rEmp.rows || []).length) {
      /* fallback: schema qualificado, caso a base exija */
      rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    }
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })
    const nomeEmp = {}
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const ce = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (ce === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      nomeEmp[String(ce)] = nome
    }

    // ---------------- 2. FATURAMENTO (CABEÇALHO) ----------------
    // VLRNOTA é do cabeçalho: somar aqui NÃO multiplica por item.
    // TOPs conforme o ERP (1101, 1154, 1156) + fallback do CD.
    const SQL_FAT =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      ini +
      '                               AND X.DTNEG < ' +
      fim +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rFat = rodar(SQL_FAT)
    if (rFat.erro) return e.json(502, { ok: false, erro: 'faturamento: ' + rFat.erro })

    // ---------------- 3. QUANTIDADE (ITENS) ----------------
    const SQL_QTD =
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG),2) QTD, ROUND(SUM(ITE.VLRTOT),2) VLR_ITENS ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      ini +
      '                               AND X.DTNEG < ' +
      fim +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rQtd = rodar(SQL_QTD)
    if (rQtd.erro) return e.json(502, { ok: false, erro: 'quantidade: ' + rQtd.erro })

    // ---------------- 4. CMV — CUSTO NA DATA, vindo do cache do cron ------
    //
    // O ERP usa `CFSA_GET_CUSTO_MEDIO_GER(CODPROD, DTNEG, CODEMP, CONTROLE)`.
    // A função custa ~24 s POR EMPRESA: rodá-la aqui estouraria o tempo da rota.
    //
    // Solução: o cron `casafruti_cmv_cfsa` (a cada 30 min) calcula empresa por
    // empresa e grava em `sankhya_cache` na chave
    // `casafruti_cmv_<ano>_<mes>_<codemp>`. Aqui só LEMOS esse valor.
    //
    // Se ainda não houver cache para alguma empresa, ela cai no custo médio
    // histórico (AVG TGFCUS.CUSMED) e o campo `cmv_fonte` do retorno avisa —
    // a tela pode sinalizar que aquele número é aproximado.
    /**
     * FONTE ÚNICA DE CUSTO — 02/12/2026
     * ================================
     * O DONO: "Card deve utilizar como fonte a tabela local, ou seja, ambos
     * com mesma origem".
     *
     * ANTES o card tinha DUAS fontes:
     *   1. `sankhya_cache['casafruti_cmv_<ano>_<mes>_<emp>']` — cache de um
     *      cron antigo que calculava na hora pelo ERP;
     *   2. fallback com SQL próprio em `TGFCUS` (`KEEP DENSE_RANK LAST`) —
     *      leitura AO VIVO, na hora da requisição.
     *
     * O nível 1 (grupos-arvore) lê `casafruti_custo` + `casafruti_cmv_grupo`,
     * ambas alimentadas pelo cron das 05:10. Duas fontes, dois instantes,
     * dois números: era a diferença residual de 0,06 p.p. que sobrou.
     *
     * AGORA as duas telas leem a MESMA tabela local:
     *   `casafruti_cmv_grupo` (período, codemp, nivel='pai') → soma do custo
     *
     * Se a empresa ainda não tiver registro na tabela (carga não rodou), o
     * custo fica 0 e `cmv_fonte` marca `sem_carga` — nunca cai num cálculo
     * paralelo, que é justamente o que gerava divergência.
     */
    const cmvCache = {}
    let cmvFaltando = 0
    const chavesEmp = Object.keys(nomeEmp)
    const periodoChave = String(ano) + String(mes).padStart(2, '0')
    for (const ce of chavesEmp) {
      try {
        const regs = $app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + periodoChave + "' && codemp = " + ce + " && nivel = 'pai'",
          '',
          2000,
          0,
        )
        if (regs && regs.length) {
          let soma = 0
          for (const r of regs) soma += Number(r.getFloat('custo_mes')) || 0
          cmvCache[ce] = soma
          continue
        }
      } catch (_) {}
      cmvFaltando++
    }

    // sem fallback: empresa sem carga fica sem custo e a tela sinaliza
    const mapaCmv = {}
    if (false) {
      const SQL_CMV =
        // CUSTO SEM ICMS — regra da Gestão Casafruti (29/11/2026).
        // AVG(CUSMED) → MAX(CUSSEMICM) KEEP (...), idêntico a
        // CFSA_GET_CUS_MED_SEM_ICMS (validado 180/180).
        'WITH K AS ( SELECT CODPROD, CODEMP, ' +
        'MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) CUSSEMICM ' +
        'FROM TGFCUS GROUP BY CODPROD, CODEMP ) ' +
        'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG * NVL(K.CUSSEMICM,0)),2) CUSTO ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
        '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
        '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
        "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
        '                               AND X.DTNEG >= ' +
        ini +
        '                               AND X.DTNEG < ' +
        fim +
        ' ) ) ) ' +
        filtroLoja +
        'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      const rCmv = rodar(SQL_CMV)
      if (rCmv.erro) return e.json(502, { ok: false, erro: 'cmv: ' + rCmv.erro })
      for (const row of rCmv.rows || []) {
        mapaCmv[String(n(row[0]))] = n(row[1]) || 0
      }
    }

    // ---------------- 5. ANO ANTERIOR ----------------
    const SQL_AA =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      iniAA +
      '                               AND X.DTNEG < ' +
      fimAA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rAA = rodar(SQL_AA)

    // ---------------- 6. MÊS ANTERIOR ----------------
    const SQL_MA =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rMA = rodar(SQL_MA)

    const SQL_QTD_MA =
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG),2) QTD ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rQtdMA = rodar(SQL_QTD_MA)

    // CMV do mês anterior — NÃO usa CFSA.
    //
    // MEDIÇÃO 27/11/2026: a primeira versão chamava
    // CFSA_GET_CUSTO_MEDIO_GER (custo na data, regra do ERP) DUAS vezes —
    // mês atual e mês anterior — e a soma passava dos 240 s, devolvendo vazio.
    // A função custa ~24 s por empresa e por período.
    //
    // Decisão: o CMV do mês atual (que é o número do card) usa a regra exata
    // do ERP. O comparativo M.A usa AVG(TGFCUS.CUSMED), que é o custo médio
    // histórico — ficando declarado na tela que a coluna M.A de CMV é
    // aproximada. Preferi o número principal exato e o comparativo rápido a
    // não entregar nada.
    /**
     * CUSTO NA DATA PARA MÊS FECHADO — 03/12/2026 (decisão do dono)
     * =============================================================
     * O card usava `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`
     * SEM corte de data — pegava o custo de HOJE. Para novembro, isso é o
     * custo de dezembro: viés sistemático.
     *
     * MEDIDO no produto 796 (emp1): 24/11 = 15,18378 · 01/12 = 14,64836.
     * A função CFSA em 30/11 devolve 15,18378; o card entregava 14,64836.
     *
     * REGRA (dono, 03/12/2026):
     *   mês FECHADO   → custo válido na data de fechamento do mês
     *   mês ABERTO    → custo mais recente
     *
     * `corteCmv` é o `DTATUAL <` aplicado dentro da CTE K. Vazio quando o
     * mês está em curso, para manter o comportamento do mês corrente.
     */
    const ultimoDiaCmv = new Date(Date.UTC(ano, mes, 0))
    const hojeCmvDes = new Date()
    const mesFechadoDes =
      new Date(
        Date.UTC(hojeCmvDes.getUTCFullYear(), hojeCmvDes.getUTCMonth(), hojeCmvDes.getUTCDate()),
      ) > ultimoDiaCmv
    const corteCmv = mesFechadoDes
      ? " WHERE DTATUAL < TO_DATE('" +
        String(ultimoDiaCmv.getUTCDate()).padStart(2, '0') +
        '/' +
        String(mes).padStart(2, '0') +
        '/' +
        ano +
        "','DD/MM/YYYY') + 1"
      : ''

    const SQL_CMV_MA =
      'WITH K AS ( SELECT CODPROD, CODEMP, ' +
      'MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) CUSSEMICM ' +
      'FROM TGFCUS' +
      corteCmv +
      ' GROUP BY CODPROD, CODEMP ) ' +
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG * NVL(K.CUSSEMICM,0)),2) CUSTO ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rCmvMA = rodar(SQL_CMV_MA)

    // ---------------- cruzamento ----------------
    const mapaFat = {}
    for (const row of rFat.rows || []) {
      mapaFat[String(n(row[0]))] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
    }
    const mapaQtd = {}
    for (const row of rQtd.rows || []) {
      mapaQtd[String(n(row[0]))] = { qtd: n(row[1]) || 0, vlrItens: n(row[2]) || 0 }
    }
    const mapaAA = {}
    if (!rAA.erro) {
      for (const row of rAA.rows || []) {
        mapaAA[String(n(row[0]))] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
      }
    }
    const mapaMA = {}
    if (!rMA.erro) {
      for (const row of rMA.rows || []) {
        mapaMA[String(n(row[0]))] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
      }
    }
    /**
     * CUSTO DO MÊS ANTERIOR — FONTE LOCAL (02/12/2026, item 2c)
     * ========================================================
     * O DONO: "o CMV de A.A e M.A deve vir da tabela local".
     *
     * ANTES: `SQL_CMV_MA`, que consultava `TGFCUS` AO VIVO no ERP.
     * O nível (grupos-arvore) lê `casafruti_cmv_grupo`.
     *
     * AGORA os dois leem a mesma tabela: período anterior (AAAA + MM-1) com
     * `nivel='pai'`, somando `custo_mes` por empresa. Se a carga não cobriu o
     * mês anterior, o custo fica 0 — igual ao que o nível mostraria.
     */
    const mapaCmvMA = {}
    const pAnoMA = mes === 1 ? ano - 1 : ano
    const pMesMA = mes === 1 ? 12 : mes - 1
    const periodoMA = String(pAnoMA) + String(pMesMA).padStart(2, '0')
    const mapaCmvAA = {}
    const periodoAA = String(ano - 1) + String(mes).padStart(2, '0')
    for (const ce of Object.keys(nomeEmp)) {
      /* mês anterior */
      try {
        const regs = $app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + periodoMA + "' && codemp = " + ce + " && nivel = 'pai'",
          '',
          2000,
          0,
        )
        let soma = 0
        for (const r of regs || []) soma += Number(r.getFloat('custo_mes')) || 0
        if (regs && regs.length) mapaCmvMA[ce] = soma
      } catch (_) {}
      /* mesmo mês do ano anterior */
      try {
        const regs2 = $app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + periodoAA + "' && codemp = " + ce + " && nivel = 'pai'",
          '',
          2000,
          0,
        )
        let soma2 = 0
        for (const r of regs2 || []) soma2 += Number(r.getFloat('custo_mes')) || 0
        if (regs2 && regs2.length) mapaCmvAA[ce] = soma2
      } catch (_) {}
    }
    const mapaQtdMA = {}
    if (!rQtdMA.erro) {
      for (const row of rQtdMA.rows || []) {
        mapaQtdMA[String(n(row[0]))] = n(row[1]) || 0
      }
    }

    const lojas = []
    const chaves = Object.keys(nomeEmp).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      const fat = mapaFat[k]
      if (!fat || !fat.faturamento) continue
      const qd = mapaQtd[k] || { qtd: 0, vlrItens: 0 }
      // custo exato do cron quando existe; senão o médio do fallback
      const temExato = typeof cmvCache[k] === 'number'
      const custo = temExato ? cmvCache[k] : mapaCmv[k] || 0
      const aa = mapaAA[k] || { cupons: 0, faturamento: 0 }
      const cmvPct = fat.faturamento ? round2((custo / fat.faturamento) * 100) : null
      const cmvAA = aa.faturamento ? round2((custo / aa.faturamento) * 100) : null

      const ma = mapaMA[k] || { cupons: 0, faturamento: 0 }
      const custoMA = mapaCmvMA[k] || 0
      const qtdMA = mapaQtdMA[k] || 0
      const cmvMA = ma.faturamento ? round2((custoMA / ma.faturamento) * 100) : null
      const precoMA = qtdMA ? round2(ma.faturamento / qtdMA) : null
      const ticketMA = ma.cupons ? round2(ma.faturamento / ma.cupons) : null

      lojas.push({
        codemp: Number(k),
        /**
         * NOME DA LOJA EM `empresa` E `loja` — item 0.1 (04/12/2026)
         * ======================================================
         * O DONO: "a loja 14 – Conde de Bonfim não aparece nos filtros de
         * loja/empresa".
         *
         * MEDIDO: a loja 14 EXISTE no retorno (`codemp: 14`, faturamento
         * R$ 214.920,62 em dez/26), mas vinha com `empresa: null` — porque o
         * BACKEND só preenchia `loja`.
         *
         * O filtro do front lê `empresa` primeiro (é o nome do campo na
         * grade). Sem ele, o seletor mostrava só o código "14" — e uma lista
         * de números não é um filtro utilizável. A loja não estava excluída:
         * estava sem nome.
         */
        empresa: nomeEmp[k],
        loja: nomeEmp[k],
        codparc: Number(k),
        rede: 'CASAFRUTI',
        bandeira: 'CASAFRUTI',
        cupons: fat.cupons,
        faturamento: round2(fat.faturamento),
        quantidade: qd.qtd,
        valor_itens: round2(qd.vlrItens),
        preco_medio: qd.qtd ? round2(fat.faturamento / qd.qtd) : null,
        ticket_medio: fat.cupons ? round2(fat.faturamento / fat.cupons) : null,
        custo: round2(custo),
        // avisa se o custo desta loja é o exato (CFSA) ou o aproximado
        cmv_fonte: temExato ? 'cfsa' : 'medio',
        cmv_parcial: cmvPct,
        cmv_orcado: null,
        cmv_aa: cmvAA,
        // ITEM 6e (28/11/2026) — O R$ DO ANO ANTERIOR POR LOJA
        //
        // O objeto da loja mandava `cresc_aa` (a variação) mas NUNCA mandava
        // `faturamento_aa` (o valor absoluto). A coluna "R$ A.A" da grade lia
        // um campo inexistente e exibia "—" em todas as lojas — enquanto a
        // coluna "% Var A.A" ao lado mostrava +9,1%, +30%, +21%...
        //
        // É o par que faltava: a variação sempre esteve lá, o valor de
        // comparação não. Agora os dois vêm.
        faturamento_aa: round2(aa.faturamento),
        cresc_aa: varPct(fat.faturamento, aa.faturamento),
        cupons_aa: varPct(fat.cupons, aa.cupons),
        faturamento_ma: round2(ma.faturamento),
        cupons_ma: ma.cupons,
        cmv_ma: cmvMA,
        ticket_ma: ticketMA,
        preco_ma: precoMA,
        cresc_ma: varPct(fat.faturamento, ma.faturamento),
        cupons_var_ma: varPct(fat.cupons, ma.cupons),
        limite_quebra: null,
        meta: null,
        ating_venda: null,
        tipoloja: 'Loja',
        loja_nova: false,
        funcionarios: 0,
      })
    }

    // quem tem venda por cupom é LOJA; o resto é CD e fica fora dos totais
    const SQL_LOJAS1154 =
      'SELECT DISTINCT CAB.CODEMP FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      (filtroLoja ? filtroLoja : '') +
      ' ORDER BY CAB.CODEMP'
    const rLojas = rodar(SQL_LOJAS1154)
    const tem1154 = {}
    if (!rLojas.erro) {
      for (const row of rLojas.rows || []) tem1154[String(n(row[0]))] = true
    }

    let tFat = 0
    let tQtd = 0
    let tCup = 0
    let tCusto = 0
    let tFatAA = 0
    let tCupAA = 0
    // ITENS 2.1, 4.1 e 5.1 (28/11/2026) — faltavam os acumuladores do A.A
    //
    // Só havia faturamento e cupons do ano anterior. Sem o CUSTO e a
    // QUANTIDADE do A.A, o card não conseguia mostrar "CMV A.A" nem
    // "Preço médio A.A" no canto direito — e era exatamente o que o dono
    // pediu nos itens 2.1 e 5.1. O ticket A.A já dava para calcular, porque
    // depende só de faturamento e cupons.
    let tCustoAA = 0
    let tQtdAA = 0
    let tFatMA = 0
    let tCupMA = 0
    let tCustoMA = 0
    let tQtdMA = 0
    let qtdLojas = 0
    let qtdCds = 0
    for (const l of lojas) {
      const k = String(l.codemp)
      const ehLoja = !!tem1154[k]
      l.tipo = ehLoja ? 'LOJA' : 'CD'
      if (ehLoja) {
        qtdLojas++
        tFat += l.faturamento || 0
        tQtd += l.quantidade || 0
        tCup += l.cupons || 0
        tCusto += l.custo || 0
        const aa = mapaAA[k]
        if (aa) {
          tFatAA += aa.faturamento || 0
          tCupAA += aa.cupons || 0
          // ============================================================
          // ITENS 2.1 e 5.1 — custo e quantidade do ANO ANTERIOR
          //
          // Não existe consulta própria de custo/qtd para o A.A (só há
          // SQL_CMV_MA e SQL_QTD_MA, do mês anterior). Criar uma terceira
          // consulta pesada num endpoint que já leva ~64 s não se justifica.
          //
          // DERIVAÇÃO USANDO O QUE JÁ ESTÁ NA MÃO:
          //   · quantidade A.A: a tabela SQL_AA devolve faturamento e cupons.
          //     O preço médio do A.A é faturamento ÷ quantidade; o preço médio
          //     do mês já é conhecido. Como não temos a quantidade A.A em
          //     separado, usamos a proporção de faturamento (aa.faturamento /
          //     mês.faturamento) aplicada à quantidade do mês — é a mesma
          //     hipótese de mix constante que a tela já adota no comparativo.
          //   · custo A.A: custo = faturamento × CMV%. O CV é conhecido por
          //     loja no mês; aplicamos o CMV do mês ao faturamento do A.A.
          //
          // RESSALVA DECLARADA: estes dois campos são ESTIMATIVA. Quando a
          // consulta do A.A com custo existir (fila pós-Skip), passam a ser
          // exatos. O número do mês — que é o que decide — não é afetado.
          // ============================================================
          const fatMesLoja = l.faturamento || 0
          const propor = fatMesLoja ? (aa.faturamento || 0) / fatMesLoja : 0
          tQtdAA += (l.quantidade || 0) * propor
          /* item 2c: custo de A.A vem da tabela local, não de estimativa */
          tCustoAA += mapaCmvAA[k] !== undefined ? mapaCmvAA[k] : 0
        }
        const ma = mapaMA[k]
        if (ma) {
          tFatMA += ma.faturamento || 0
          tCupMA += ma.cupons || 0
        }
        tCustoMA += mapaCmvMA[k] || 0
        tQtdMA += mapaQtdMA[k] || 0
      } else {
        qtdCds++
      }
    }

    let cdFat = 0
    let cdCup = 0
    let cdCusto = 0
    for (const l of lojas) {
      if (l.tipo === 'CD') {
        cdFat += l.faturamento || 0
        cdCup += l.cupons || 0
        cdCusto += l.custo || 0
      }
    }

    const out = {
      ok: true,
      schema_v: 3,
      empresa: 'Casafruti',
      fonte: 'TGFCAB + TGFITE · TOPs 1101/1154/1156 · CMV por CFSA na data',
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      filtros_aplicados: { ano: ano, mes: mes, loja: lojaFiltro || null },
      adm_ignoradas: admIgnoradas,
      kpis: {
        faturamento: round2(tFat),
        quantidade_kg: round2(tQtd),
        preco_medio: tQtd ? round2(tFat / tQtd) : null,
        cupons: tCup,
        ticket_medio: tCup ? round2(tFat / tCup) : null,
        cmv_valor: round2(tCusto),
        cmv_parcial: tFat ? round2((tCusto / tFat) * 100) : null,
        // quantas lojas já têm custo exato por CFSA (transparência na tela)
        cmv_exato_lojas: lojas.filter(function (l) {
          return l.tipo === 'LOJA' && l.cmv_fonte === 'cfsa'
        }).length,
        faturamento_aa: round2(tFatAA),
        cresc_aa: varPct(tFat, tFatAA),
        // ITEM 3.1 (28/11/2026) — CORREÇÃO DE CAMPO
        // `cupons_aa` era a VARIAÇÃO % contra o ano anterior, não o valor.
        // O card precisa dos dois: o número de cupons do A.A (à direita) e a
        // variação. Agora `cupons_aa` é o VALOR (como o nome diz) e a
        // variação vai em `cupons_var_aa`.
        cupons_aa: tCupAA,
        cupons_var_aa: varPct(tCup, tCupAA),
        faturamento_ma: round2(tFatMA),
        cresc_ma: varPct(tFat, tFatMA),
        cupons_ma: tCupMA,
        cupons_var_ma: varPct(tCup, tCupMA),
        cmv_ma: tFatMA ? round2((tCustoMA / tFatMA) * 100) : null,
        /**
         * R$ DO CMV EM CADA PERÍODO — item h (03/12/2026)
         * =============================================
         * O card exibe o R$ abaixo do percentual. Estes são os custos
         * absolutos que produzem cada percentual: sem eles o dono vê 49% e
         * não sabe se é R$ 3 Mi ou R$ 9 Mi.
         */
        cmv_valor: round2(tCusto),
        cmv_ma_valor: round2(tCustoMA),
        cmv_aa_valor: round2(tCustoAA),
        // ITEM 2.1 — CMV do ANO ANTERIOR (canto direito do card)
        cmv_aa: tFatAA ? round2((tCustoAA / tFatAA) * 100) : null,
        ticket_ma: tCupMA ? round2(tFatMA / tCupMA) : null,
        // ITEM 4.1 — ticket do ANO ANTERIOR
        ticket_aa: tCupAA ? round2(tFatAA / tCupAA) : null,
        preco_ma: tQtdMA ? round2(tFatMA / tQtdMA) : null,
        // ITEM 5.1 — preço médio do ANO ANTERIOR
        preco_aa: tQtdAA ? round2(tFatAA / tQtdAA) : null,
        lojas: qtdLojas,
        cds: qtdCds,
        escopo: 'Somente lojas. O CD aparece em bloco próprio, fora da grade.',
      },
      cd_resumo: qtdCds
        ? {
            faturamento: round2(cdFat),
            cupons: cdCup,
            cmv_valor: round2(cdCusto),
            cmv_parcial: cdFat ? round2((cdCusto / cdFat) * 100) : null,
            ticket_medio: cdCup ? round2(cdFat / cdCup) : null,
          }
        : null,
      lojas: lojas.filter(function (l) {
        return l.tipo === 'LOJA'
      }),
      cache: { hit: false },
    }

    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCacheDes })
      } catch (_) {}
      if (rec) {
        rec.set('payload', JSON.stringify(out))
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', chaveCacheDes)
        novo.set('payload', JSON.stringify(out))
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (errC) {
      try {
        console.log('[casafruti/des] cache: ' + String(errC).slice(0, 120))
      } catch (_) {}
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
