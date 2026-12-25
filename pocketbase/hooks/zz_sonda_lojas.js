// SONDA TEMPORÁRIA — CADASTRO LOJAS (25/12/2026). Removida logo após a medição.
routerAdd(
  'GET',
  '/backend/v1/zz_sonda_lojas',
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
          timeout: 90,
        })
        if (res.statusCode !== 200)
          return { erro: 'edge HTTP ' + res.statusCode, body: String(res.body || '').slice(0, 300) }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 200) }
      }
    }
    const out = {}
    out.empresas = rodar('SELECT CODEMP, RAZAOABREV, CGC FROM TSIEMP ORDER BY CODEMP')
    out.bandeiras = rodar(
      "SELECT NOMEPARC, CODPARC FROM TGFPAR WHERE NOMEPARC LIKE '%-CR-%' OR NOMEPARC LIKE '%-EB-%' OR NOMEPARC LIKE '%-ST-%' OR NOMEPARC LIKE '%-ATV-%' ORDER BY NOMEPARC",
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
