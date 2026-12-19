/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/emp6diag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const out = {}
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
    /* a MESMA conta do agregado, e a do detalhe, item a item, para achar quem difere */
    const sql =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=6 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=2 THEN C.QTDEST ELSE 0 END) QINV ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=6 GROUP BY C.CODEMP,C.CODPROD,C.DTCONTAGEM) ' +
      'SELECT B1.CODPROD, ROUND(B1.QSD,3) QSD, ' +
      ' NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DTCONTAGEM,B1.CODEMP,NULL),0) C, ' +
      ' ROUND(B1.QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DTCONTAGEM,B1.CODEMP,NULL),0),2) V ' +
      'FROM B1 WHERE ABS(B1.QSD) > 0.001 ORDER BY ABS(B1.QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DTCONTAGEM,B1.CODEMP,NULL),0)) ASC'
    const r = rodar(sql)
    out.totais =
      rodar(
        'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=6 GROUP BY CODEMP), ' +
          'B1 AS (SELECT C.CODPROD, SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
          ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=6 GROUP BY C.CODPROD) ' +
          "SELECT COUNT(*) N, ROUND(SUM(QSD),3) Q, ROUND(SUM(QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,TO_DATE('04/12/2026','DD/MM/YYYY'),6,NULL),0)),2) V FROM B1",
      ).rows || null
    /* os 15 menores valores — a diferenca de 60,65 e pequena, deve estar aqui */
    out.menores = (r.rows || []).slice(0, 15)
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
