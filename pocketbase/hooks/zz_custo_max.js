/**
 * SONDA TEMPORARIA - por que o custo para em 22/12: a rota corta em SYSDATE? qual o MAX(DTATUAL) real?
 */
routerAdd(
  'GET',
  '/backend/v1/zz-custo-max',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const edge = $secrets.get('PGE_EDGE_URL') || ''
    const sec = $secrets.get('PGE_PROXY_SECRET') || ''
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    let cc = {}
    try {
      cc = JSON.parse(cfg.getString('config') || '{}')
    } catch (_) {}
    const limpo = function (v) {
      const s = String(v || '').trim()
      return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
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
          timeout: 170,
        })
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        return rb.rows || []
      } catch (err) {
        return [{ e: String(err).slice(0, 120) }]
      }
    }
    /* MAX(DTATUAL) por empresa, e a data de hoje do ERP */
    const r1 = rodar(
      'SELECT CODEMP, ' +
        "TO_CHAR(MAX(DTATUAL),'YYYY-MM-DD') MAXDT, COUNT(*) QTD " +
        'FROM TGFCUS WHERE CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
        'AND DTATUAL >= TRUNC(SYSDATE) - 31 GROUP BY CODEMP ORDER BY CODEMP',
    )
    const r2 = rodar("SELECT TO_CHAR(SYSDATE,'YYYY-MM-DD HH24:MI') AGORA FROM DUAL")
    /* quantos dias para tras o ERP tem custo */
    const r3 = rodar(
      "SELECT CODEMP, TO_CHAR(MAX(DTATUAL),'YYYY-MM-DD') MAXDT FROM TGFCUS " +
        'WHERE CODEMP IN (1,3,10,12) GROUP BY CODEMP ORDER BY CODEMP',
    )
    return e.json(200, { ok: true, ultimos_31d: r1, agora_erp: r2, max_geral: r3 })
  },
  $apis.requireAuth(),
)
