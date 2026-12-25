// SONDA TEMPORÁRIA 2 — parceiros/bandeiras Extrafruti. Removida em seguida.
routerAdd(
  'GET',
  '/backend/v1/zz_sonda2',
  (e) => {
    if (!e.auth) return e.unauthorizedError('auth')
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 120,
        })
        if (res.statusCode !== 200)
          return {
            erro: 'edge HTTP ' + res.statusCode,
            bruto: String(res.body || '').slice(0, 400),
          }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return {
            erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows',
            bruto: JSON.stringify(d).slice(0, 400),
          }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 250) }
      }
    }
    const out = {}
    out.t1 = rodar('SELECT COUNT(*) N FROM TGFPAR')
    out.t2 = rodar('SELECT CODPARC, NOMEPARC, AD_CODCENCUS FROM TGFPAR WHERE ROWNUM <= 5')
    out.t3 = rodar("SELECT COUNT(*) N FROM TGFPAR WHERE NOMEPARC LIKE '%-CR-%'")
    out.t4 = rodar(
      "SELECT CODPARC, NOMEPARC FROM TGFPAR WHERE NOMEPARC LIKE '%-CR-%' AND ROWNUM <= 12 ORDER BY NOMEPARC",
    )
    out.t5 = rodar(
      "SELECT CODPARC, NOMEPARC FROM TGFPAR WHERE NOMEPARC LIKE '%-EB-%' AND ROWNUM <= 12 ORDER BY NOMEPARC",
    )
    out.t6 = rodar(
      'SELECT CODEMP, COUNT(DISTINCT CODPARC) PARCS FROM TGFCAB WHERE CODEMP IN (4,10) GROUP BY CODEMP',
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
