/** SONDA TEMPORARIA — 24/12/2026. Subgrupos de OUTROS no ERP. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_outros', (e) => {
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
  const sql =
    'SELECT G.CODGRUPOPROD COD, G.DESCRGRUPOPROD NOME, G.CODGRUPAI PAI, ' +
    'COUNT(DISTINCT P.CODPROD) PRODS, ' +
    'ROUND(SUM(NVL(I.VLRTOT,0)),2) FAT, ROUND(SUM(I.QTDNEG),3) QTD ' +
    'FROM TGFGRU G LEFT JOIN TGFPRO P ON P.CODGRUPOPROD = G.CODGRUPOPROD ' +
    'LEFT JOIN TGFITE I ON I.CODPROD = P.CODPROD AND I.NUNOTA IN ' +
    "(SELECT C.NUNOTA FROM TGFCAB C WHERE C.TIPMOV='V' AND C.DTNEG>=TO_DATE('01/11/2026','DD/MM/YYYY') AND C.DTNEG<TO_DATE('01/12/2026','DD/MM/YYYY')) " +
    'WHERE G.CODGRUPAI = 130000 OR G.CODGRUPOPROD = 130000 ' +
    'GROUP BY G.CODGRUPOPROD, G.DESCRGRUPOPROD, G.CODGRUPAI ORDER BY G.CODGRUPOPROD'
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
    return e.json(200, {
      status: res.statusCode,
      sql: sql,
      linhas: rb.rows || [],
      erro: rb.errorMessage || null,
    })
  } catch (err) {
    return e.json(200, { erro: String(err) })
  }
})
