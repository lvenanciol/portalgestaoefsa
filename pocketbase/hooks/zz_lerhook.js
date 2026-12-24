/** SONDA TEMPORARIA — 24/12/2026. TOPs das vendas de 130200/130300. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_tops', (e) => {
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
    "SELECT G.CODGRUPOPROD SUB, C.CODTIPOPER TOP, NVL(T.DESCROPER,'?') NOME_TOP, " +
    'COUNT(DISTINCT C.NUNOTA) NFS, ROUND(SUM(NVL(I.VLRTOT,0)),2) FAT ' +
    'FROM TGFCAB C JOIN TGFITE I ON I.NUNOTA=C.NUNOTA ' +
    'JOIN TGFPRO P ON P.CODPROD=I.CODPROD JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
    'LEFT JOIN TGFTOP T ON T.CODTIPOPER=C.CODTIPOPER ' +
    "WHERE G.CODGRUPAI = 130000 AND C.TIPMOV='V' " +
    "AND C.DTNEG>=TO_DATE('01/11/2026','DD/MM/YYYY') AND C.DTNEG<TO_DATE('01/12/2026','DD/MM/YYYY') " +
    "GROUP BY G.CODGRUPOPROD, C.CODTIPOPER, NVL(T.DESCROPER,'?') ORDER BY 1,5 DESC"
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
      linhas: rb.rows || [],
      erro: rb.errorMessage || null,
    })
  } catch (err) {
    return e.json(200, { erro: String(err) })
  }
})
