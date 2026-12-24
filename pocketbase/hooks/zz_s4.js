/** SONDA TEMPORARIA — 24/12/2026. Compara as 2 reguas do CMC. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_s4', (e) => {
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
  const TOP = ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) '
  const BASE =
    ' FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
    ' LEFT JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
    " WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
    TOP +
    ' AND CAB.CODEMP BETWEEN 1 AND 15 AND ' +
    W
  const PAI =
    'CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END'
  const FILHO = 'NVL(G.CODGRUPOPROD,-1)'
  const out = {}
  // 1) soma por PAI = quanto N1/N2 veem em 80000
  out.porPai = rodar(
    'SELECT ' +
      PAI +
      ' COD, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, COUNT(DISTINCT ITE.CODPROD) PRODS' +
      BASE +
      ' GROUP BY ' +
      PAI +
      ' HAVING ' +
      PAI +
      ' = 80000',
  )
  // 2) soma por FILHO, e o PAI de cada filho — os filhos de 80000
  const rF = rodar(
    'SELECT ' +
      FILHO +
      ' COD, ' +
      PAI +
      ' PAIREAL, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC' +
      BASE +
      ' GROUP BY ' +
      FILHO +
      ', ' +
      PAI,
  )
  out.porFilhoTotal = rF.erro || (rF.rows || []).length
  const filhos = []
  let somaFilhos = 0
  for (const r of rF.rows || []) {
    const cod = Number(r[0])
    const pai = Number(r[1])
    const cmc = Number(r[2]) || 0
    if (pai === 80000 || cod === 80000) {
      filhos.push([cod, pai, Math.round(cmc * 100) / 100])
      somaFilhos += cmc
    }
  }
  out.filhosDe80000 = filhos
  out.somaFilhos = Math.round(somaFilhos * 100) / 100
  // 3) quem tem o PAI 80000 mas o FILHO nao e' filho declarado de 80000 em TGFGRU
  out.orfaos = rodar(
    'SELECT ' +
      FILHO +
      ' COD, ' +
      PAI +
      ' PAIREAL, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC' +
      BASE +
      ' AND (' +
      PAI +
      ') = 80000 GROUP BY ' +
      FILHO +
      ', ' +
      PAI,
  )
  return e.json(200, out)
})
