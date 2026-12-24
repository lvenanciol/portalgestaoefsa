/** SONDA TEMPORARIA — 24/12/2026. N3 x N2 no CMC. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_n3', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const grupo = String(q.grupo || '10000')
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
    " CAB.DTNEG>=TO_DATE('01/11/2026','DD/MM/YYYY') AND CAB.DTNEG<TO_DATE('01/12/2026','DD/MM/YYYY') "
  const out = { grupo: grupo }
  // A) PRODUTOS QUE VENDERAM no grupo (base do N3 hoje)
  out.venderam = rodar(
    'SELECT COUNT(DISTINCT ITE.CODPROD) PRODUTOS, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) FAT ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (1101,1154,1156) AND NVL(G.CODGRUPAI,G.CODGRUPOPROD)=" +
      grupo +
      ' AND ' +
      W,
  )
  // B) PRODUTOS QUE TIVERAM ENTRADA no grupo (base do CMC do N2)
  out.comEntrada = rodar(
    'SELECT COUNT(DISTINCT ITE.CODPROD) PRODUTOS, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ' +
      'COUNT(DISTINCT CAB.NUNOTA) NFS ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
      'AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) ' +
      'AND NVL(G.CODGRUPAI,G.CODGRUPOPROD)=' +
      grupo +
      ' AND ' +
      W,
  )
  // C) quantos produtos tem entrada mas NAO venderam (os que faltam no N3)
  out.entradaSemVenda = rodar(
    'SELECT COUNT(*) PRODUTOS FROM ( ' +
      ' SELECT ITE.CODPROD FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      ' JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      " WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) " +
      ' AND NVL(G.CODGRUPAI,G.CODGRUPOPROD)=' +
      grupo +
      ' AND ' +
      W +
      ' AND ITE.CODPROD NOT IN ( SELECT I2.CODPROD FROM TGFCAB C2 JOIN TGFITE I2 ON I2.NUNOTA=C2.NUNOTA ' +
      "   WHERE C2.TIPMOV='V' AND C2.CODTIPOPER IN (1101,1154,1156) AND " +
      W.replace('CAB.', 'C2.') +
      ' ) ' +
      ' GROUP BY ITE.CODPROD )',
  )
  return e.json(200, out)
})
