/// <reference path="../pb_data/types.d.ts" />
/** SONDA: por que so o A.A zera, se a janela e valida no ERP. SO MEDICAO. */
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
        return {
          http: res.statusCode,
          n: (rb.rows || []).length,
          rows: (rb.rows || []).slice(0, 3),
        }
      } catch (e) {
        return { err: String(e) }
      }
    }
    const sql = function (tops, ini, fim) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (" +
        tops +
        ') AND CAB.DTNEG >= ' +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        ' GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const D25a = "TO_DATE('01/12/2025','DD/MM/YYYY')"
    const D25b = "TO_DATE('01/01/2026','DD/MM/YYYY')"
    const D26a = "TO_DATE('01/12/2026','DD/MM/YYYY')"
    const D26b = "TO_DATE('01/01/2027','DD/MM/YYYY')"
    const out = {
      consumo_1109_dez2025: rodar(sql('1109', D25a, D25b)),
      consumo_1109_dez2026: rodar(sql('1109', D26a, D26b)),
      perda_1111_dez2025_3rows: rodar(sql('1111', D25a, D25b)),
    }
    throw new Error('AA::' + JSON.stringify(out))
  },
  function (app) {},
)
