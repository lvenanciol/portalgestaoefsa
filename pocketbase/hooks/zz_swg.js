/** SONDA TEMPORARIA — 25/12/2026. Contrato de TGFCUS + teste de escrita. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_swg', (e) => {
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
  const out = {}
  // colunas de TGFCUS e obrigatoriedade
  out.colunas = rodar(
    'SELECT COLUMN_NAME, DATA_TYPE, NULLABLE, DATA_DEFAULT FROM ALL_TAB_COLUMNS ' +
      "WHERE TABLE_NAME='TGFCUS' ORDER BY COLUMN_ID",
  )
  // chave primaria
  out.pk = rodar(
    'SELECT C.COLUMN_NAME FROM ALL_CONSTRAINTS K JOIN ALL_CONS_COLUMNS C ' +
      'ON C.CONSTRAINT_NAME=K.CONSTRAINT_NAME AND C.OWNER=K.OWNER ' +
      "WHERE K.TABLE_NAME='TGFCUS' AND K.CONSTRAINT_TYPE='P' ORDER BY C.POSITION",
  )
  // existe sequence/trigger?
  out.objetos = rodar(
    "SELECT OBJECT_NAME, OBJECT_TYPE FROM ALL_OBJECTS WHERE OBJECT_NAME LIKE 'TGFCUS%' " +
      "AND OBJECT_TYPE IN ('SEQUENCE','TRIGGER') ORDER BY 1",
  )
  return e.json(200, out)
})
