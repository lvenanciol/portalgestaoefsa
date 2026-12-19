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
        if (res.statusCode !== 200)
          return { erro: 'HTTP ' + res.statusCode, corpo: String(res.raw || '').slice(0, 180) }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: 'sem rows', corpo: JSON.stringify(dd).slice(0, 180) }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 160) }
      }
    }

    /* SQL minimo: valoriza um produto de uma loja na data da contagem */
    const t1 = rodar(
      'SELECT V.CODEMP, COUNT(*) N, ' +
        ' ROUND(SUM(V.QSD * NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) ' +
        '  FROM TGFCUS TC WHERE TC.CODEMP = V.CODEMP AND TC.CODPROD = V.CODPROD AND TC.DTATUAL <= V.DTCONTAGEM ' +
        ' ), NVL(CFSA_GET_CUS_MED_SEM_ICMS(V.CODPROD, V.DTCONTAGEM, V.CODEMP, NULL), 0))), 2) EST ' +
        'FROM ( SELECT CODEMP, CODPROD, DTCONTAGEM, QSD FROM ( ' +
        '  SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
        '  FROM TGFCTE C JOIN (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=4 GROUP BY CODEMP) U ' +
        '  ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
        '  WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=4 GROUP BY C.CODEMP, C.CODPROD, C.DTCONTAGEM ' +
        '  ) X ) V GROUP BY V.CODEMP',
    )
    out.passos.push(
      t1.erro ? 'ERRO: ' + t1.erro + ' ' + (t1.corpo || '') : 'ok rows=' + JSON.stringify(t1.rows),
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
