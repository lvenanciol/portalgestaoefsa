/** SONDA TEMPORARIA — 24/12/2026. TOP 1502: onde entra. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda1502', (e) => {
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
      return rb.rows || []
    } catch (er) {
      return [['ERRO', String(er).slice(0, 90)]]
    }
  }
  const W =
    " CAB.DTNEG>=TO_DATE('01/11/2026','DD/MM/YYYY') AND CAB.DTNEG<TO_DATE('01/12/2026','DD/MM/YYYY') "
  const out = {}
  // 1) a 1502 por TIPMOV no mes
  out.porTipmov = rodar(
    "SELECT NVL(CAB.TIPMOV,'?') TIPMOV, COUNT(DISTINCT CAB.NUNOTA) NFS, " +
      'ROUND(SUM(NVL(ITE.VLRTOT,0)),2) VALOR FROM TGFCAB CAB ' +
      'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      'WHERE CAB.CODTIPOPER=1502 AND ' +
      W +
      " GROUP BY NVL(CAB.TIPMOV,'?')",
  )
  // 2) a 1502 dentro da regua do R$ CMC (TIPMOV='C')
  out.naReguaCmc = rodar(
    'SELECT COUNT(DISTINCT CAB.NUNOTA) NFS, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) VALOR ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      "WHERE CAB.CODTIPOPER=1502 AND CAB.TIPMOV='C' AND ITE.QTDNEG>0 AND " +
      W,
  )
  // 3) a 1502 dentro da regua de VENDAS (1101,1154,1156)
  out.naReguaVendas = rodar(
    'SELECT COUNT(DISTINCT CAB.NUNOTA) NFS FROM TGFCAB CAB ' +
      'WHERE CAB.CODTIPOPER=1502 AND CAB.CODTIPOPER IN (1101,1154,1156) AND ' +
      W,
  )
  // 4) a 1502 na regua do INVENTARIO (faltas: 1500,1502)
  out.naReguaInventario = rodar(
    'SELECT COUNT(DISTINCT CAB.NUNOTA) NFS, ROUND(SUM(NVL(ITE.QTDNEG,0)),3) QTD ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      "WHERE CAB.CODTIPOPER IN (1500,1502) AND CAB.TIPMOV IN ('C','V') AND " +
      W,
  )
  return e.json(200, out)
})
