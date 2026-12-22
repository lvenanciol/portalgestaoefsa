/// <reference path="../pb_data/types.d.ts" />
/**
 * PERIODOS DE ESTOQUE E INVENTARIO — TAREFAS INVTR e STOCK, 21/12/2026
 * ===================================================================
 * O DONO pediu, no nivel 1 dos cards Inventario e Estoques, uma coluna
 * "todos" que abre TODOS os periodos da loja (todos os anos), no mesmo
 * layout do N1, uma linha por periodo.
 *
 * A REGRA DA COLUNA (definida pelo dono em 21/12/2026):
 *   TGFCTE.SEQUENCIA = 1  -> ESTOQUE MENSAL        -> card Estoques
 *   TGFCTE.SEQUENCIA > 1  -> CONTAGEM / INVENTARIO -> card Inventario
 *
 * INVENTARIO — le `casafruti_estoque_resumo` (tipo='inventario'), que ja tem
 * uma linha por (loja, competencia) com itens e valor. Leitura de indice.
 *
 * ESTOQUE — o resumo NAO guarda o estoque mensal (so 'inventario' e 'atual'),
 * entao agrego `casafruti_estoque_periodo` com sequencia = 1.
 *
 * DOIS DEFEITOS MEDIDOS na emp 1, em 21/12/2026, que a agregacao evita:
 *  1) A MESMA DATA EM DUAS COMPETENCIAS. A data 2026-11-10 aparece com
 *     4.644 linhas em periodo=202611 E em periodo=202612. Somar as duas
 *     dava 9.150 itens e R$ 2.131.872,90 — o dobro do N1.
 *  2) A COMPETENCIA ERRADA. A de 202612 vale R$ 1.065.936,45 e a de 202611
 *     vale R$ 576.292,71; o N1 do card mostra R$ 576.299,10. A certa e' a
 *     competencia do MES DA DATA.
 * O N1 mostra, por competencia, a contagem MAIS RECENTE daquele mes — e' o
 * mesmo criterio do SQL do card (MAX(DTCONTAGEM) com SEQUENCIA = 1). Entao
 * aqui: agrupo por competencia, pego a maior data dela e somo as linhas
 * dessa (competencia, data), contando cada produto uma vez.
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-periodos', (e) => {
  const auth = e.auth
  if (!auth) return e.unauthorizedError('Autenticacao obrigatoria.')

  const q = e.requestInfo().query || {}
  const tipo = String(q.tipo || 'inventario').trim()
  const empFiltro = String(q.empresa || '').trim()
  const soEmp = /^\d+$/.test(empFiltro)

  /* ---------------- INVENTARIO: leitura direta do resumo ---------------- */
  if (tipo === 'inventario') {
    let filtro = "tipo_estoque = 'inventario'"
    if (soEmp) filtro += ' && codemp = ' + empFiltro
    let linhas = []
    try {
      linhas = $app.findRecordsByFilter(
        'casafruti_estoque_resumo',
        filtro,
        'codemp,-data_ref',
        2000,
        0,
      )
    } catch (err) {
      /* ERRO NAO VIRA LISTA VAZIA — varredura item (d), 21/12/2026 */
      try {
        console.log('[periodos] inventario falhou: ' + String(err).slice(0, 160))
      } catch (_) {}
      return e.json(502, { ok: false, erro: 'periodos: ' + String(err) })
    }
    const out = []
    for (const r of linhas || []) {
      out.push({
        codemp: r.getInt('codemp'),
        periodo: String(r.getString('periodo') || ''),
        data: String(r.get('data_ref') || '').slice(0, 10),
        itens: r.getFloat('itens') || 0,
        valor: r.getFloat('valor') || 0,
        linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
      })
    }
    try {
      console.log('[periodos] inventario emp=' + (empFiltro || 'todas') + ' -> ' + out.length)
    } catch (_) {}
    return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
  }

  /* ---------------- ESTOQUE: agrega estoque_periodo seq=1 ---------------- */
  if (!soEmp) {
    /* consolidado varreria 394 mil linhas: devolve vazio com o motivo */
    return e.json(200, {
      ok: true,
      tipo: tipo,
      total: 0,
      periodos: [],
      aviso: 'informe ?empresa=<codemp>',
    })
  }

  const mapa = {}
  let pg = 0
  const t0 = Date.now()
  while (pg < 120) {
    let lote = []
    try {
      lote = $app.findRecordsByFilter(
        'casafruti_estoque_periodo',
        'codemp = ' + empFiltro + ' && sequencia = 1',
        'id',
        1000,
        pg * 1000,
      )
    } catch (err) {
      try {
        console.log('[periodos] estoque falhou: ' + String(err).slice(0, 160))
      } catch (_) {}
      return e.json(502, { ok: false, erro: 'periodos estoque: ' + String(err) })
    }
    if (!lote || !lote.length) break
    for (const r of lote) {
      const d = String(r.get('data_ref') || '').slice(0, 10)
      if (!d) continue
      const per = String(r.getString('periodo') || '')
      if (!per) continue
      if (!mapa[per]) mapa[per] = { maiorData: '', datas: {} }
      const g = mapa[per]
      if (d > g.maiorData) g.maiorData = d
      const chave = d
      if (!g.datas[chave]) g.datas[chave] = { itens: 0, valor: 0, prods: {} }
      const ac = g.datas[chave]
      const cp = String(r.getInt('codprod'))
      /* cada produto conta UMA vez por (competencia, data) */
      if (ac.prods[cp]) continue
      ac.prods[cp] = 1
      if ((r.getFloat('qtd') || 0) !== 0) ac.itens += 1
      ac.valor += r.getFloat('valor') || 0
    }
    if (lote.length < 1000) break
    pg++
  }

  const out = []
  for (const per in mapa) {
    const g = mapa[per]
    const ac = g.datas[g.maiorData]
    if (!ac) continue
    out.push({
      codemp: Number(empFiltro),
      data: g.maiorData,
      periodo: per,
      itens: ac.itens,
      valor: Math.round(ac.valor * 100) / 100,
      linhas_sem_custo: 0,
    })
  }
  out.sort(function (a, b) {
    return a.data < b.data ? 1 : a.data > b.data ? -1 : 0
  })

  try {
    console.log(
      '[periodos] estoque emp=' +
        empFiltro +
        ' -> ' +
        out.length +
        ' competencias · ' +
        (pg + 1) +
        ' paginas · ' +
        (Date.now() - t0) +
        'ms',
    )
  } catch (_) {}

  return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
})
