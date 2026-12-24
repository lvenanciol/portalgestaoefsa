/** SONDA TEMPORARIA — 24/12/2026. Por que o N1 da 145715.19 e o N3 151518.39. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_s5', (e) => {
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
        return s && s.indexOf('\u2022') === -1 ? s : ''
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
      return { rows: rb.rows || [], erro: rb.errorMessage || null }
    } catch (er) {
      return { rows: [], erro: String(er).slice(0, 90) }
    }
  }
  const W =
    " CAB.DTNEG>=TO_DATE('01/12/2026','DD/MM/YYYY') AND CAB.DTNEG<TO_DATE('01/01/2027','DD/MM/YYYY') "
  const out = {}
  // SEM filtro de TOP nenhum: qual o total de 80000?
  out.semFiltroTop = rodar(
    'SELECT ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC FROM TGFCAB CAB ' +
      'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA LEFT JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
      'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 AND CAB.CODEMP BETWEEN 1 AND 15 AND " +
      W +
      ' AND CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END = 80000',
  )
  // Com o filtro de TOP atual
  out.comTopAtual = rodar(
    'SELECT ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC FROM TGFCAB CAB ' +
      'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA LEFT JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
      'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 AND CAB.CODEMP BETWEEN 1 AND 15 AND " +
      W +
      ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200) ' +
      ' AND CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END = 80000',
  )
  // sem filtro de CODEMP
  out.semFiltroEmp = rodar(
    'SELECT ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC FROM TGFCAB CAB ' +
      'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA LEFT JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
      'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 AND " +
      W +
      ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) ' +
      ' AND CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END = 80000',
  )
  return e.json(200, out)
})
