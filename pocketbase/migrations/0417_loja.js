/// <reference path="../pb_data/types.d.ts" />
/** SONDA: faturamento de dez/2025 por empresa — a loja 14 existia? SO MEDICAO. */
migrate(
  function (app) {
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    const cfgRec = app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    let cc = {}
    try {
      const s1 = cfgRec.getString('config')
      if (s1) cc = JSON.parse(s1)
    } catch (_) {}
    if (!cc || !Object.keys(cc).length) {
      try {
        const o1 = cfgRec.get('config')
        if (o1 && typeof o1 === 'object') cc = o1
      } catch (_) {}
    }
    const limpo = function (v) {
      const s = String(v || '').trim()
      return s && s.indexOf('•') === -1 ? s : ''
    }
    const cred = {
      base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
      x_token: limpo(cc.x_token) || limpo(cc.token),
      user: String(cc.user || '').trim(),
      password: limpo(cc.password),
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
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 200,
        })
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        return rb.rows || []
      } catch (e) {
        return []
      }
    }
    /* faturamento TOTAL (qualquer TOP de venda) em dez/2025 e dez/2026 */
    const janela = function (ini, fim) {
      return rodar(
        'SELECT CAB.CODEMP, COUNT(*) CUP, ROUND(SUM(CAB.VLRNOTA),2) FAT ' +
          'FROM TGFCAB CAB ' +
          "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
          ini +
          ' AND CAB.DTNEG < ' +
          fim +
          ' GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP',
      )
    }
    const d25 = janela("TO_DATE('01/12/2025','DD/MM/YYYY')", "TO_DATE('01/01/2026','DD/MM/YYYY')")
    const d26 = janela("TO_DATE('01/12/2026','DD/MM/YYYY')", "TO_DATE('01/01/2027','DD/MM/YYYY')")
    const simpl = function (rows) {
      const out = []
      for (let i = 0; i < rows.length; i++) out.push(rows[i][0] + ':' + rows[i][1])
      return out.join(',')
    }
    throw new Error(
      'LOJA::' +
        'DEZ2025=' +
        simpl(d25) +
        ' ||| DEZ2026=' +
        simpl(d26) +
        ' ||| tem14_25=' +
        (simpl(d25).indexOf('14:') >= 0) +
        ' tem14_26=' +
        (simpl(d26).indexOf('14:') >= 0),
    )
  },
  function (app) {},
)
