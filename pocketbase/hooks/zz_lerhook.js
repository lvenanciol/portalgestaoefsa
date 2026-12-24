/** SONDA TEMPORARIA — 24/12/2026. As TOPs de venda real incluem 1101/1154/1156? REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_vendas', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const edgeE = String($secrets.get('PGE_EDGE_URL') || '')
  const secE = String($secrets.get('PGE_PROXY_SECRET') || '')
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
  // TODAS as TOPs de venda real (1101/1154/1156) que existem em nov/2026, e quanto somam por subgrupo de OUTROS
  const sql =
    'SELECT C.CODTIPOPER TOP, G.CODGRUPOPROD SUB, COUNT(DISTINCT C.NUNOTA) NFS, ROUND(SUM(NVL(I.VLRTOT,0)),2) FAT ' +
    'FROM TGFCAB C JOIN TGFITE I ON I.NUNOTA=C.NUNOTA JOIN TGFPRO P ON P.CODPROD=I.CODPROD ' +
    'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
    "WHERE C.TIPMOV='V' AND C.CODTIPOPER IN (1101,1154,1156) " +
    "AND C.DTNEG>=TO_DATE('01/11/2026','DD/MM/YYYY') AND C.DTNEG<TO_DATE('01/12/2026','DD/MM/YYYY') " +
    'GROUP BY C.CODTIPOPER, G.CODGRUPOPROD ORDER BY 4 DESC'
  try {
    const res = $http.send({
      url: edgeE,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secE },
      body: JSON.stringify({
        op: 'dbExplorer',
        empresa: 'casafruti',
        credenciais: cred,
        payload: {
          requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
        },
      }),
      timeout: 170,
    })
    const dd = res.json || {}
    const rb = (dd.data && dd.data.responseBody) || {}
    const rows = rb.rows || []
    // totais por subgrupo
    const porSub = {}
    let total = 0
    for (const r of rows) {
      const s = String(r[1])
      porSub[s] = (porSub[s] || 0) + Number(r[3] || 0)
      total += Number(r[3] || 0)
    }
    return e.json(200, {
      status: res.statusCode,
      total: Math.round(total * 100) / 100,
      porSubgrupo: porSub,
      linhas: rows.slice(0, 60),
      erro: rb.errorMessage || null,
    })
  } catch (err) {
    return e.json(200, { erro: String(err) })
  }
})
