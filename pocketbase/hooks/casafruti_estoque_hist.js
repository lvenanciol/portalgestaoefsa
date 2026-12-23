/// <reference path="../pb_data/types.d.ts" />
/**
 * CARGA HISTORICA DE ESTOQUE — PENDENCIA 2, 22/12/2026.
 * Traz do ERP TODAS as datas de TGFCTE de uma loja numa janela de meses,
 * AGREGADAS por (data, sequencia). Regra do custo: a oficial do projeto
 * (MAX(CUSSEMICM) KEEP DENSE_RANK LAST ORDER BY DTATUAL com DTATUAL <= data).
 * Grava em `casafruti_estoque_hist` (unico por codemp+data_ref+tipo_estoque):
 * 'mensal' = sequencia 1 pura (fechamento) · 'contagem' = existe seq > 1.
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-historico', (e) => {
  if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
  const q = e.requestInfo().query || {}
  const emp = parseInt(String(q.empresa || ''), 10) || 0
  const meses = Math.min(36, Math.max(1, parseInt(String(q.meses || '12'), 10) || 12))
  if (!emp) return e.json(400, { ok: false, erro: 'informe ?empresa=<codemp>' })

  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
  if (!edge) return e.json(502, { ok: false, erro: 'sem edge' })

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
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }

  const rodar = function (sql) {
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        timeout: 300,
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
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (ec) {
      return { erro: String(ec).slice(0, 140) }
    }
  }

  const sqlHist =
    "SELECT TO_CHAR(C.DTCONTAGEM,'YYYY-MM-DD') D, NVL(C.SEQUENCIA,1) SEQ, " +
    'COUNT(DISTINCT C.CODPROD) PRODS, ROUND(SUM(C.QTDEST),3) QTD, ' +
    'ROUND(SUM(C.QTDEST * NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) ' +
    'FROM TGFCUS TC WHERE TC.CODEMP = C.CODEMP AND TC.CODPROD = C.CODPROD ' +
    'AND TC.DTATUAL <= C.DTCONTAGEM),0)),2) VALOR ' +
    'FROM TGFCTE C WHERE C.CODEMP = ' +
    emp +
    ' ' +
    'AND C.DTCONTAGEM >= ADD_MONTHS(TRUNC(SYSDATE), -' +
    meses +
    ') ' +
    'AND NVL(C.SEQUENCIA,1) IN (1,2) ' +
    "GROUP BY TO_CHAR(C.DTCONTAGEM,'YYYY-MM-DD'), NVL(C.SEQUENCIA,1) " +
    'ORDER BY 1 DESC, 2'

  const t0 = Date.now()
  const r = rodar(sqlHist)
  if (r.erro) {
    try {
      console.log('[historico] SQL falhou emp=' + emp + ': ' + r.erro)
    } catch (_) {}
    return e.json(502, { ok: false, erro: 'historico SQL: ' + r.erro })
  }

  const porData = {}
  for (const row of r.rows || []) {
    const d = String(row[0] || '').slice(0, 10)
    if (!d) continue
    const sq = Number(row[1]) || 1
    if (!porData[d]) porData[d] = { seq1: null, seq2: null }
    const reg = { prods: Number(row[2]) || 0, qtd: Number(row[3]) || 0, valor: Number(row[4]) || 0 }
    if (sq === 1) porData[d].seq1 = reg
    else if (!porData[d].seq2) porData[d].seq2 = reg
  }

  let colHist = null
  try {
    colHist = $app.findCollectionByNameOrId('casafruti_estoque_hist')
  } catch (_) {}
  if (!colHist) return e.json(500, { ok: false, erro: 'colecao hist ausente' })

  const gravados = []
  const erros = []
  let nDatas = 0
  for (const d of Object.keys(porData)) {
    const g = porData[d]
    nDatas++
    const periodo = d.slice(0, 4) + d.slice(5, 7)
    const par = [
      ['mensal', g.seq1],
      ['contagem', g.seq2],
    ]
    for (const tp of par) {
      const tipo = tp[0]
      const reg = tp[1]
      if (!reg) continue
      try {
        const f = "data_ref = '" + d + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_hist', f)
        } catch (_) {}
        const alvo = rec || new Record(colHist)
        alvo.set('codemp', emp)
        alvo.set('data_ref', d)
        alvo.set('periodo', periodo)
        alvo.set('tipo_estoque', tipo)
        alvo.set('itens', reg.prods)
        alvo.set('valor', reg.valor)
        $app.save(alvo)
        gravados.push({ data: d, tipo: tipo, itens: reg.prods, valor: reg.valor })
      } catch (err) {
        erros.push({ data: d, tipo: tipo, erro: String(err).slice(0, 90) })
      }
    }
  }

  try {
    console.log(
      '[historico] emp=' +
        emp +
        ' meses=' +
        meses +
        ' datas=' +
        nDatas +
        ' gravados=' +
        gravados.length +
        ' erros=' +
        erros.length +
        ' ' +
        (Date.now() - t0) +
        'ms',
    )
  } catch (_) {}

  return e.json(200, {
    ok: true,
    empresa: emp,
    meses: meses,
    datas: nDatas,
    gravados: gravados.length,
    erros: erros.length,
    ms: Date.now() - t0,
    detalhe_erros: erros.slice(0, 6),
    amostra: gravados.slice(0, 4),
  })
})

/**
 * SONDA TEMPORARIA — 22/12/2026, INVTR c.
 * Mostra, por (data, sequencia), quantas linhas e a soma de QTDEST, para
 * decidir se `EST. DEPOIS = 0` e' dado do ERP ou defeito de leitura.
 * REMOVER depois da medicao.
 */
routerAdd('GET', '/backend/v1/casafruti/_sonda_seq', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const emp = parseInt(String(q.empresa || '1'), 10) || 1
  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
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
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }
  const sql =
    "SELECT TO_CHAR(DTCONTAGEM,'YYYY-MM-DD') D, NVL(SEQUENCIA,1) SEQ, COUNT(*) LIN, " +
    'ROUND(SUM(NVL(QTDEST,0)),2) SOMA, ' +
    'SUM(CASE WHEN NVL(QTDEST,0)>0 THEN 1 ELSE 0 END) POS, ' +
    'SUM(CASE WHEN NVL(QTDEST,0)<0 THEN 1 ELSE 0 END) NEG ' +
    'FROM TGFCTE WHERE CODEMP = ' +
    emp +
    ' ' +
    'AND DTCONTAGEM >= ADD_MONTHS(TRUNC(SYSDATE),-14) ' +
    "GROUP BY TO_CHAR(DTCONTAGEM,'YYYY-MM-DD'), NVL(SEQUENCIA,1) " +
    'ORDER BY 1 DESC, 2'
  try {
    const res = $http.send({
      url: edge,
      method: 'POST',
      timeout: 240,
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
    const dd = res.json || {}
    const rb = (dd.data && dd.data.responseBody) || {}
    return e.json(200, { ok: true, emp: emp, rows: rb.rows || [] })
  } catch (ec) {
    return e.json(500, { ok: false, erro: String(ec).slice(0, 160) })
  }
})
