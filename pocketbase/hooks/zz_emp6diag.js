/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/emp6diag',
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
    const sql =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=6 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODPROD, MAX(C.DTCONTAGEM) DT, SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=6 GROUP BY C.CODPROD) ' +
      'SELECT B1.CODPROD, ROUND(B1.QSD,3) QSD ' +
      'FROM B1 WHERE ABS(B1.QSD) > 0.001 AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DT,6,NULL),0) <= 0.01 ' +
      'ORDER BY ABS(B1.QSD) DESC'
    const r = rodar(sql)
    const lista = (r.rows || []).map(function (x) {
      return Number(x[0])
    })
    const out = { n: lista.length, comBase: [], somaValor: 0 }

    /* para cada um, ver se a base local tem custo > 0,01 ate 04/12 */
    for (const cp of lista) {
      try {
        const reg = $app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + cp + " && codemp = 6 && data_ref <= '2026-12-04'",
          '-data_ref,-id',
          1,
          0,
        )
        if (reg && reg.length) {
          const v = Number(reg[0].getFloat('cussemicm')) || 0
          if (v > 0.01) out.comBase.push([cp, v])
        }
      } catch (_) {}
    }
    /* o qsd de cada um que entrou pela base */
    const qsdMap = {}
    for (const x of r.rows || []) qsdMap[String(x[0])] = Number(x[1])
    let soma = 0
    const det = []
    for (const p of out.comBase) {
      const q = qsdMap[String(p[0])] || 0
      soma += q * p[1]
      det.push([p[0], q, p[1], Math.round(q * p[1] * 100) / 100])
    }
    out.detalhe = det
    out.somaValor = Math.round(soma * 100) / 100
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
