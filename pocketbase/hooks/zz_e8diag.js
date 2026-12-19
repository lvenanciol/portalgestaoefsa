/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/e8diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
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
    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 175,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 140) }
      }
    }
    const out = {}
    /* TGFCUS cru do 18421 */
    out.tgfcus = rodar(
      "SELECT TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM FROM (" +
        ' SELECT DTATUAL, CUSSEMICM FROM TGFCUS WHERE CODEMP=8 AND CODPROD=18421 ORDER BY DTATUAL DESC) WHERE ROWNUM <= 8',
    ).rows
    /* a funcao na data do inventario */
    out.func_16 = rodar(
      "SELECT CFSA_GET_CUS_MED_SEM_ICMS(18421, TO_DATE('16/12/2026','DD/MM/YYYY'), 8, NULL) V FROM DUAL",
    ).rows
    /* o KEEP com <= 16/12 */
    out.keep_16 = rodar(
      "SELECT MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) V, TO_CHAR(MAX(DTATUAL),'YYYY-MM-DD') D FROM TGFCUS WHERE CODEMP=8 AND CODPROD=18421 AND DTATUAL <= TO_DATE('16/12/2026','DD/MM/YYYY')",
    ).rows
    /* o que o SQL_ITEM usa como DTREF para a emp 8 */
    out.dtref = rodar(
      "SELECT TO_CHAR(DTCONTAGEM,'YYYY-MM-DD') D, SEQUENCIA, COUNT(*) N FROM TGFCTE WHERE CODEMP=8 AND SEQUENCIA IN (1,2) GROUP BY DTCONTAGEM, SEQUENCIA ORDER BY DTCONTAGEM DESC",
    ).rows
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
