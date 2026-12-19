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
    return e.json(200, {
      /* o custo do 18421 em 16/12 pela CFSA com e sem data */
      cfsa16: rodar(
        "SELECT CFSA_GET_CUS_MED_SEM_ICMS(18421, TO_DATE('16/12/2026','DD/MM/YYYY'), 8, NULL) V FROM DUAL",
      ).rows,
      /* e o QTDNEG do 16/12 no TGFCUS de QUALQUER produto dessa nota? */
      tgfcus_nota: rodar(
        "SELECT COUNT(*) N FROM TGFCUS WHERE CODEMP=8 AND DTATUAL=TO_DATE('16/12/2026','DD/MM/YYYY')",
      ).rows,
      /* itens da nota 7144696 no TGFCUS */
      tgfcus_itens_nota: rodar(
        "SELECT COUNT(*) N FROM TGFCUS T WHERE T.CODEMP=8 AND T.DTATUAL=TO_DATE('16/12/2026','DD/MM/YYYY') AND T.CODPROD=18421",
      ).rows,
      /* a data exata em que o 102.71 aparece em qualquer tabela de custo */
      cmp: rodar(
        "SELECT TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM, QTDNEG FROM TGFCUS WHERE CODEMP=8 AND CODPROD=18421 AND CUSSEMICM > 50",
      ).rows,
    })
  },
  $apis.requireAuth(),
)
