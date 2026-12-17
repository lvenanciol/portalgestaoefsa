/// <reference path="../pb_data/types.d.ts" />
/** SONDA: TGFITE tem VLRLIQUID? Qual o nome certo? SO LEITURA. */
migrate(
  function (app) {
    let cred = null
    try {
      const cfg = app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          cc = JSON.parse(cfg.getString('config') || '{}')
        } catch (_) {}
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('•') === -1 ? s : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodar = function (sql) {
      try {
        const r = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 180,
        })
        if (r.statusCode !== 200) return { erro: 'HTTP ' + r.statusCode }
        const dd = r.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (e) {
        return { erro: String(e).slice(0, 110) }
      }
    }
    const out = {}
    /* 1) colunas de TGFITE */
    const r1 = rodar(
      "SELECT COLUMN_NAME FROM ALL_TAB_COLUMNS WHERE TABLE_NAME = 'TGFITE' AND COLUMN_NAME LIKE '%VLR%'",
    )
    out.colunas_vlr = r1.rows || r1.erro
    /* 2) teste de vendas SEM VLRLIQUID (so QTDNEG e VLRTOT) */
    const r2 = rodar(
      'SELECT CAB.CODEMP, COUNT(*) QTD FROM TGFCAB CAB ' +
        'JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= TO_DATE('01/11/2026','DD/MM/YYYY') " +
        "AND CAB.DTNEG < TO_DATE('01/12/2026','DD/MM/YYYY') " +
        'GROUP BY CAB.CODEMP ORDER BY 1',
    )
    out.vendas_por_emp = r2.rows || r2.erro
    /* 3) com VLRLIQUID, para ver se a coluna existe */
    const r3 = rodar(
      'SELECT COUNT(*) N, SUM(ITE.VLRLIQUID) SOMA FROM TGFCAB CAB ' +
        'JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= TO_DATE('01/11/2026','DD/MM/YYYY') " +
        "AND CAB.DTNEG < TO_DATE('01/12/2026','DD/MM/YYYY')",
    )
    out.teste_vlrliquid = r3.rows || r3.erro
    throw new Error('COL::' + JSON.stringify(out))
  },
  function (app) {},
)
