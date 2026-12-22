/// <reference path="../pb_data/types.d.ts" />
/**
 * CARGA HISTORICA DE ESTOQUE — PENDENCIA 2, 22/12/2026.
 * ====================================================
 * Traz do ERP TODAS as datas de TGFCTE de uma loja numa janela de meses,
 * AGREGADAS por (data, sequencia) — nao produto a produto.
 *
 * POR QUE AGREGADO
 * 12 meses de uma loja sao ~160 mil linhas de TGFCTE; escrever isso pela
 * API do PocketBase (teto de 1.000 por pagina, escrita de 5 linhas por
 * chamada) inviabiliza. O que as LISTAS precisam e' (data, sequencia,
 * itens, valor) — 33 linhas por loja. MEDIDO: 7,9 s no ERP por loja.
 *
 * A REGRA DO CUSTO e' a oficial do projeto:
 *   MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) com DTATUAL <=
 *   DTCONTAGEM — a mesma de `casafruti_custo` e do card.
 *
 * GRAVACAO: em `casafruti_estoque_resumo`, que JA' tem indice unico em
 * (codemp, periodo, tipo_estoque). O campo `periodo` recebe
 * `<AAAAMM>_<data>` para nao colidir quando a loja tem mais de uma data no
 * mesmo mes (contagem no meio do mes + fechamento no fim).
 * `tipo_estoque` = 'mensal' quando sequencia = 1 pura (sem par >1 na data);
 * 'contagem' quando a data tem sequencia > 1.
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-historico', (e) => {
  if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
  const q = e.requestInfo().query || {}
  const emp = parseInt(String(q.empresa || ''), 10) || 0
  const meses = Math.min(24, Math.max(1, parseInt(String(q.meses || '12'), 10) || 12))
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

  const hoje = new Date()
  const deAno = hoje.getUTCFullYear() - (meses > 12 ? 1 : 0)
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

  /* agrupa por data: uma linha por data, com a sequencia que a LISTA usa */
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

  let colRes = null
  try {
    colRes = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
  } catch (_) {}
  if (!colRes) return e.json(500, { ok: false, erro: 'colecao resumo ausente' })

  const gravados = []
  const erros = []
  let nDatas = 0
  for (const d of Object.keys(porData)) {
    const g = porData[d]
    nDatas++
    const periodo = d.slice(0, 4) + d.slice(5, 7) + '_' + d.replace(/-/g, '')
    /**
     * A LINHA DA LISTA E' A DO ESTOQUE MENSAL (seq 1); quando a data NAO tem
     * sequencia 1 pura (so contagem), nao entra como mensal.
     */
    if (g.seq1) {
      try {
        const f1 = "periodo = '" + periodo + "' && codemp = " + emp + " && tipo_estoque = 'mensal'"
        let rec1 = null
        try {
          rec1 = $app.findFirstRecordByFilter('casafruti_estoque_resumo', f1)
        } catch (_) {}
        const a1 = rec1 || new Record(colRes)
        a1.set('codemp', emp)
        a1.set('periodo', periodo)
        a1.set('data_ref', d)
        a1.set('tipo_estoque', 'mensal')
        a1.set('itens', g.seq1.prods)
        a1.set('valor', g.seq1.valor)
        a1.set('linhas_sem_custo', 0)
        $app.save(a1)
        gravados.push({ data: d, tipo: 'mensal', itens: g.seq1.prods, valor: g.seq1.valor })
      } catch (err1) {
        erros.push({ data: d, tipo: 'mensal', erro: String(err1).slice(0, 90) })
      }
    }
    if (g.seq2) {
      try {
        const f2 =
          "periodo = '" + periodo + "' && codemp = " + emp + " && tipo_estoque = 'contagem'"
        let rec2 = null
        try {
          rec2 = $app.findFirstRecordByFilter('casafruti_estoque_resumo', f2)
        } catch (_) {}
        const a2 = rec2 || new Record(colRes)
        a2.set('codemp', emp)
        a2.set('periodo', periodo)
        a2.set('data_ref', d)
        a2.set('tipo_estoque', 'contagem')
        a2.set('itens', g.seq2.prods)
        a2.set('valor', g.seq2.valor)
        a2.set('linhas_sem_custo', 0)
        $app.save(a2)
        gravados.push({ data: d, tipo: 'contagem', itens: g.seq2.prods, valor: g.seq2.valor })
      } catch (err2) {
        erros.push({ data: d, tipo: 'contagem', erro: String(err2).slice(0, 90) })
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
    amostra: gravados.slice(0, 6),
  })
})
