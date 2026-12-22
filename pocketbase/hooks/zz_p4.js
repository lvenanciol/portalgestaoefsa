/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — custo do N1 atual. Remover depois. */
routerAdd('GET', '/backend/v1/zz/p4', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const edge = String($secrets.get('PGE_EDGE_URL') || '')
  const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
  let cred = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      const s = cfg.getString('config')
      if (s) cred = JSON.parse(s)
    }
  } catch (_) {}
  const limpo = function (v) {
    const t = String(v || '').trim()
    return t && t.indexOf('\u2022') === -1 ? t : ''
  }
  const rodar = function (sql) {
    const t0 = Date.now()
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        timeout: 170,
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: {
            base_url: limpo(cred.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cred.x_token) || limpo(cred.token),
            user: String(cred.user || '').trim(),
            password: limpo(cred.password),
          },
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
      })
      const d = res.json || {}
      const rb = (d.data && d.data.responseBody) || {}
      return {
        ms: Date.now() - t0,
        status: res.statusCode,
        linhas: (rb.rows || []).length,
        erro: rb.rows === undefined ? 'sem rows' : null,
      }
    } catch (er) {
      return { ms: Date.now() - t0, erro: String(er).slice(0, 120) }
    }
  }
  const FILTRO =
    'FROM TGFEST E LEFT JOIN TGFPRO P ON P.CODPROD = E.CODPROD ' +
    'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
    'WHERE E.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
    '  AND (G.CODGRUPOPROD IS NULL OR G.CODGRUPOPROD NOT IN (130300,140000,150000,160000)) ' +
    '  AND (G.CODGRUPAI IS NULL OR G.CODGRUPAI NOT IN (130300,140000,150000,160000)) '
  const out = {}
  // A: como está hoje (funcao 2x por linha)
  out.a_atual = rodar(
    'SELECT E.CODEMP, ROUND(SUM(NVL(E.ESTOQUE,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0)),2) VALOR, ' +
      'COUNT(*) ITENS, SUM(CASE WHEN NVL(E.ESTOQUE,0) <> 0 AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0) <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO ' +
      FILTRO +
      'GROUP BY E.CODEMP ORDER BY E.CODEMP',
  )
  // B: so quantidade (sem custo) — piso do tempo
  out.b_sem_custo = rodar(
    'SELECT E.CODEMP, COUNT(*) ITENS, ROUND(SUM(NVL(E.ESTOQUE,0)),4) QTD ' +
      FILTRO +
      'GROUP BY E.CODEMP ORDER BY E.CODEMP',
  )
  // C: funcao 1x por linha (guarda o custo em subconsulta)
  out.c_funcao_1x = rodar(
    'SELECT CODEMP, ROUND(SUM(QTD * CUSTO),2) VALOR, COUNT(*) ITENS, ' +
      'SUM(CASE WHEN QTD <> 0 AND CUSTO <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO FROM ( ' +
      'SELECT E.CODEMP CODEMP, NVL(E.ESTOQUE,0) QTD, NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0) CUSTO ' +
      FILTRO +
      ') T GROUP BY CODEMP ORDER BY CODEMP',
  )
  return e.json(200, out)
})
