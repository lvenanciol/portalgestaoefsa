/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — paridade custo base x funcao ERP. Remover. */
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
        linhas: rb.rows || [],
        erro: rb.rows === undefined ? 'sem rows' : null,
      }
    } catch (er) {
      return { ms: Date.now() - t0, erro: String(er).slice(0, 120) }
    }
  }
  const emp = parseInt(String((e.requestInfo().query || {}).empresa || '1'), 10)
  const FILTRO =
    'FROM TGFEST E LEFT JOIN TGFPRO P ON P.CODPROD = E.CODPROD ' +
    'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
    'WHERE E.CODEMP = ' +
    emp +
    ' ' +
    '  AND (G.CODGRUPOPROD IS NULL OR G.CODGRUPOPROD NOT IN (130300,140000,150000,160000)) ' +
    '  AND (G.CODGRUPAI IS NULL OR G.CODGRUPAI NOT IN (130300,140000,150000,160000)) '
  const out = { empresa: emp }
  // 1) produto a produto do ERP
  const t0 = Date.now()
  const p = rodar(
    'SELECT E.CODPROD, NVL(SUM(E.ESTOQUE),0) QTD ' +
      FILTRO +
      'GROUP BY E.CODPROD ORDER BY E.CODPROD',
  )
  out.erp_ms = p.ms
  out.erp_linhas = (p.linhas || []).length
  const qtd = {}
  for (const r of p.linhas || []) qtd[String(Number(r[0]))] = Number(r[1]) || 0
  // 2) custo da base local, na data de hoje (teto)
  const hoje = new Date().toISOString().slice(0, 10)
  const mapaC = {}
  try {
    const rs = $app.findRecordsByFilter(
      'casafruti_custo',
      'codemp = ' + emp + " && data_ref <= '" + hoje + "'",
      'codprod,-data_ref',
      200000,
      0,
    )
    for (const c of rs) {
      const k = String(c.getInt('codprod'))
      if (mapaC[k] === undefined) mapaC[k] = c.getFloat('cussemicm') || 0
    }
    out.base_linhas = rs.length
  } catch (er) {
    out.base_erro = String(er).slice(0, 150)
  }
  out.base_produtos = Object.keys(mapaC).length
  // 3) total pelo custo da base (regua > 0.01)
  let vBase = 0
  let nSem = 0
  let nBase = 0
  for (const k of Object.keys(qtd)) {
    const q = qtd[k]
    const cb = mapaC[k]
    const c = cb !== undefined && cb > 0.01 ? cb : 0
    if (c === 0 && q !== 0) nSem++
    if (cb !== undefined && cb > 0.01) nBase++
    vBase += Math.round(q * c * 100) / 100
  }
  out.valor_base = Math.round(vBase * 100) / 100
  out.com_custo_base = nBase
  out.sem_custo = nSem
  // 4) total pela funcao do ERP
  const f = rodar(
    'SELECT ROUND(SUM(NVL(E.ESTOQUE,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0)),2) VALOR, COUNT(*) ITENS ' +
      FILTRO +
      'GROUP BY E.CODEMP',
  )
  out.erp_func_ms = f.ms
  out.valor_funcao = f.linhas && f.linhas[0] ? Number(f.linhas[0][0]) : null
  out.itens_funcao = f.linhas && f.linhas[0] ? Number(f.linhas[0][1]) : null
  out.dif =
    out.valor_funcao !== null ? Math.round((out.valor_base - out.valor_funcao) * 100) / 100 : null
  out.total_ms = Date.now() - t0
  return e.json(200, out)
})
