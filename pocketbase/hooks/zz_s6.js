/** SONDA TEMPORARIA — 24/12/2026. SQL do N1 x LEFT JOIN + teste de save. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_s6', (e) => {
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
      return { rows: [], erro: String(er).slice(0, 120) }
    }
  }
  const W =
    " AND CAB.DTNEG>=TO_DATE('01/12/2026','DD/MM/YYYY') AND CAB.DTNEG<TO_DATE('01/01/2027','DD/MM/YYYY') "
  const TOP = ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) '
  const CASE =
    'CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END'
  const SEL =
    'SELECT ' +
    CASE +
    ' COD, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) NFS FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA '
  const W2 =
    "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " + TOP + ' AND CAB.CODEMP BETWEEN 1 AND 15 ' + W
  const out = {}
  // A) EXATAMENTE o SQL do N1 (INNER JOIN TGFPRO)
  out.inner = rodar(
    SEL +
      'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      W2 +
      ' GROUP BY ' +
      CASE +
      ' HAVING ' +
      CASE +
      ' = 80000',
  )
  // B) com LEFT JOIN TGFPRO
  out.left = rodar(
    SEL +
      'LEFT JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      W2 +
      ' GROUP BY ' +
      CASE +
      ' HAVING ' +
      CASE +
      ' = 80000',
  )
  // C) teste de SAVE no sankhya_cache
  try {
    let r = null
    try {
      r = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: '_teste_save_sonda' })
    } catch (_) {}
    if (!r) {
      const cl = $app.findCollectionByNameOrId('sankhya_cache')
      r = new Record(cl)
      r.set('chave', '_teste_save_sonda')
    }
    r.set('payload', JSON.stringify({ t: 1 }))
    r.set('gerado_em', new Date().toISOString())
    $app.save(r)
    out.save = 'OK'
    try {
      $app.delete(r)
    } catch (_) {}
  } catch (es) {
    out.save = 'ERRO: ' + String(es).slice(0, 200)
  }
  return e.json(200, out)
})
