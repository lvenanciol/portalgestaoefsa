/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/invdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const out = { passos: [] }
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

    /* a MESMA conta do SQL_AGG, mas SEM agrupar por loja e com o QINV/QSD por produto */
    const sql =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=4 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=2 THEN C.QTDEST ELSE 0 END) QINV ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=4 GROUP BY C.CODEMP,C.CODPROD,C.DTCONTAGEM) ' +
      'SELECT COUNT(*) N, ROUND(SUM(QSD),3) SOMA_QSD, ROUND(SUM(QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,DTCONTAGEM,CODEMP,NULL),0)),2) V_FUNCAO, ' +
      ' ROUND(SUM(QSD*NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP=B1.CODEMP AND TC.CODPROD=B1.CODPROD AND TC.DTATUAL<=B1.DTCONTAGEM),0)),2) V_TGFCUS, ' +
      ' SUM(CASE WHEN NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP=B1.CODEMP AND TC.CODPROD=B1.CODPROD AND TC.DTATUAL<=B1.DTCONTAGEM),0) <= 0.01 THEN 1 ELSE 0 END) QTD_SEM_CUSTO ' +
      'FROM B1'
    const r = rodar(sql)
    out.passos.push(r.erro ? 'ERRO ' + r.erro : JSON.stringify(r.rows))

    /* os 10 maiores que NAO tem custo em TGFCUS ate a data */
    const sql2 =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=4 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=4 GROUP BY C.CODEMP,C.CODPROD,C.DTCONTAGEM) ' +
      'SELECT B1.CODPROD, ROUND(B1.QSD,3) Q, ' +
      ' NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP=B1.CODEMP AND TC.CODPROD=B1.CODPROD AND TC.DTATUAL<=B1.DTCONTAGEM),-1) C_TGFCUS, ' +
      ' NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DTCONTAGEM,B1.CODEMP,NULL),-1) C_FUNC ' +
      'FROM B1 WHERE ABS(B1.QSD) > 0 ' +
      'ORDER BY ABS(B1.QSD * NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DTCONTAGEM,B1.CODEMP,NULL),0)) DESC'
    const r2 = rodar(sql2 + '')
    out.passos.push('top=' + (r2.erro ? r2.erro : JSON.stringify((r2.rows || []).slice(0, 10))))
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
