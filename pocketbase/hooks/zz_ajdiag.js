/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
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
    /* a NF 7144696: tipo de movimento e natureza */
    out.nf7144696 = rodar(
      "SELECT CAB.NUNOTA, CAB.TIPMOV, CAB.CODNAT, NAT.DESCRNAT, TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') D, " +
        ' ITE.CODPROD, ITE.QTDNEG, ITE.VLRTOT, ROUND(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0),4) UNIT ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA LEFT JOIN TGFNAT NAT ON NAT.CODNAT=CAB.CODNAT ' +
        'WHERE CAB.NUNOTA=7144696',
    ).rows
    /* quais naturezas existem para o produto no ano */
    out.nats = rodar(
      'SELECT CAB.CODNAT, NAT.DESCRNAT, CAB.TIPMOV, COUNT(*) N FROM TGFCAB CAB ' +
        'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA LEFT JOIN TGFNAT NAT ON NAT.CODNAT=CAB.CODNAT ' +
        "WHERE CAB.CODEMP=8 AND ITE.CODPROD=18421 AND CAB.DTNEG >= TO_DATE('01/01/2026','DD/MM/YYYY') " +
        'GROUP BY CAB.CODNAT, NAT.DESCRNAT, CAB.TIPMOV ORDER BY N DESC',
    ).rows
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
