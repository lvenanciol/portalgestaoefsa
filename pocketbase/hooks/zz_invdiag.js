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
    if (!cred || !cred.x_token) return e.json(400, { erro: 'sem credencial' })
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
    const CTE =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=4 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD, ' +
      ' SUM(CASE WHEN C.SEQUENCIA=2 THEN C.QTDEST ELSE 0 END) QINV ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=4 GROUP BY C.CODEMP,C.CODPROD,C.DTCONTAGEM) '
    /* A: funcao (atual) */
    const a = rodar(
      CTE +
        'SELECT ROUND(SUM(QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,DTCONTAGEM,CODEMP,NULL),0)),2) V FROM B1',
    )
    out.passos.push('A funcao=' + JSON.stringify(a.rows || a.erro))
    /* B: subconsulta TGFCUS com corte */
    const b = rodar(
      CTE +
        'SELECT ROUND(SUM(QSD*NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP=B1.CODEMP AND TC.CODPROD=B1.CODPROD AND TC.DTATUAL<=B1.DTCONTAGEM),0)),2) V FROM B1',
    )
    out.passos.push('B tgfcus<= =' + JSON.stringify(b.rows || b.erro))
    /* C: sem corte — para comparar */
    const c = rodar(
      CTE +
        'SELECT ROUND(SUM(QSD*NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP=B1.CODEMP AND TC.CODPROD=B1.CODPROD),0)),2) V FROM B1',
    )
    out.passos.push('C tgfcus hoje=' + JSON.stringify(c.rows || c.erro))
    /* D: soma so QSD para conferir universo */
    const d = rodar(CTE + 'SELECT COUNT(*) N, ROUND(SUM(QSD),3) Q FROM B1')
    out.passos.push('D universo=' + JSON.stringify(d.rows || d.erro))
    /* E: min/max DTATUAL de TGFCUS para produtos desta loja */
    const f = rodar(
      CTE +
        "SELECT COUNT(*) N, MIN(TC.DTATUAL) MN, MAX(TC.DTATUAL) MX FROM TGFCUS TC WHERE TC.CODEMP=4 AND TC.DTATUAL<=TO_DATE('24/11/2026','DD/MM/YYYY')",
    )
    out.passos.push('E tgfcus corte=' + JSON.stringify(f.rows || f.erro))
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
