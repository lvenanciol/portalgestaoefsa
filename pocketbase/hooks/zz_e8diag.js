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
    /* existe QUALQUER linha de TGFCUS para 18421 em 16/12? */
    out.tgfcus_1612 = rodar(
      "SELECT CODEMP, CODPROD, TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM, CUSMED " +
        "FROM TGFCUS WHERE CODEMP=8 AND CODPROD=18421 AND DTATUAL >= TO_DATE('01/12/2026','DD/MM/YYYY')",
    ).rows
    /* e a entrada de NF? */
    out.entrada = rodar(
      "SELECT TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') D, ITE.QTDNEG, ITE.VLRTOT, " +
        ' ROUND(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0),4) UNIT ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
        "WHERE CAB.CODEMP=8 AND ITE.CODPROD=18421 AND CAB.DTNEG >= TO_DATE('01/12/2026','DD/MM/YYYY') " +
        ' ORDER BY CAB.DTNEG DESC',
    ).rows
    /* quantas linhas de TGFCUS existem para produtos do inventario em 16/12? */
    out.tgfcus_1612_total = rodar(
      "SELECT COUNT(*) N FROM TGFCUS WHERE CODEMP=8 AND DTATUAL = TO_DATE('16/12/2026','DD/MM/YYYY')",
    ).rows
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
