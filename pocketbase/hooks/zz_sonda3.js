routerAdd(
  'GET',
  '/backend/v1/zz_sonda3',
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
          timeout: 150,
        })
        if (res.statusCode !== 200)
          return { erro: 'edge ' + res.statusCode, bruto: String(res.body || '').slice(0, 300) }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 250) }
      }
    }
    const out = {}
    out.band = rodar(
      "SELECT SUBSTR(NOMEPARC, INSTR(NOMEPARC,'-')+1, 2) BAND, COUNT(*) N FROM TGFPAR WHERE AD_CODCENCUS >= 10105000 AND AD_CODCENCUS < 10107000 GROUP BY SUBSTR(NOMEPARC, INSTR(NOMEPARC,'-')+1, 2) ORDER BY 2 DESC",
    )
    out.cr = rodar(
      'SELECT CODPARC, NOMEPARC, AD_CODCENCUS FROM TGFPAR WHERE AD_CODCENCUS >= 10106000 AND AD_CODCENCUS < 10107000 AND ROWNUM <= 15 ORDER BY NOMEPARC',
    )
    out.eb = rodar(
      'SELECT CODPARC, NOMEPARC, AD_CODCENCUS FROM TGFPAR WHERE AD_CODCENCUS >= 10105000 AND AD_CODCENCUS < 10106000 AND ROWNUM <= 15 ORDER BY NOMEPARC',
    )
    out.atv = rodar("SELECT COUNT(*) N FROM TGFPAR WHERE NOMEPARC LIKE '%-ATV-%'")
    out.st = rodar("SELECT COUNT(*) N FROM TGFPAR WHERE NOMEPARC LIKE '%-ST-%'")
    out.dist = rodar(
      "SELECT C.CODEMP, P.CODPARC, P.NOMEPARC, ROUND(SUM(C.VLRNOTA),2) V FROM TGFCAB C JOIN TGFPAR P ON P.CODPARC=C.CODPARC WHERE C.CODEMP IN (4,10) AND C.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-1) AND C.TIPMOV='V' GROUP BY C.CODEMP, P.CODPARC, P.NOMEPARC ORDER BY 4 DESC",
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
