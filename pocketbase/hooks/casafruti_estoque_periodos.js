/// <reference path="../pb_data/types.d.ts" />
/**
 * PERIODOS DE ESTOQUE E INVENTARIO — TAREFAS INVTR e STOCK, 21/12/2026
 * ===================================================================
 * O DONO pediu, no nivel 1 dos cards Inventario e Estoques, uma coluna
 * "todos" que abre TODOS os periodos da loja (todos os anos), no mesmo
 * layout do N1, uma linha por periodo.
 *
 * A REGRA DA COLUNA (definida pelo dono em 21/12/2026):
 *   TGFCTE.SEQUENCIA = 1  -> ESTOQUE MENSAL       -> card Estoques
 *   TGFCTE.SEQUENCIA > 1  -> CONTAGEM / INVENTARIO -> card Inventario
 *
 * DUAS FONTES, DE PROPOSITO
 *  · INVENTARIO: `casafruti_estoque_resumo` ja tem uma linha por
 *    (loja, competencia, tipo='inventario') com itens e valor — leitura
 *    de indice, 1 consulta.
 *  · ESTOQUE: o resumo NAO guarda o estoque mensal (so 'inventario' e
 *    'atual'). A fonte e' `casafruti_estoque_periodo` com sequencia = 1;
 *    agrego por data somando `valor` e `qtd`, que e' exatamente o que o N1
 *    do card Estoques mostra. Medido: emp 1 tem 23.912 linhas (24 paginas
 *    de 1.000) — ~4 s, e so' quando o usuario abre aquela loja.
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
    /* consolidado nao cabe: seria varrer 394 mil linhas. Devolve as lojas. */
    return e.json(200, {
      ok: true,
      tipo: tipo,
      total: 0,
      periodos: [],
      aviso: 'informe ?empresa=<codemp>',
    })
  }

  /**
   * DEDUPLICAR POR (DATA, PRODUTO) — medido em 21/12/2026.
   * ======================================================
   * A mesma data aparece gravada em DUAS competencias (a carga grava a
   * contagem no mes dela e no mes seguinte). MEDIDO na emp 1:
   *   data 2026-11-10 em periodo 202611 -> 4.644 linhas
   *   data 2026-11-10 em periodo 202612 -> 4.644 linhas (as MESMAS)
   * Somar as duas dava 9.150 itens e R$ 2.131.872,90 — o DOBRO do N1, que
   * mostra 4.709 itens e R$ 576 mil. Por isso guardo o conjunto de produtos
   * ja vistos em cada data e conto cada um UMA vez.
   */
  const porData = {}
  const vistos = {}
  let pg = 0
  const t0 = Date.now()
  while (pg < 120) {
    let lote = []
    try {
      lote = $app.findRecordsByFilter(
        'casafruti_estoque_periodo',
        'codemp = ' + empFiltro + ' && sequencia = 1',
        'data_ref,id',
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
      if (!porData[d]) {
        porData[d] = {
          codemp: r.getInt('codemp'),
          data: d,
          periodo: d.slice(0, 4) + d.slice(5, 7),
          itens: 0,
          valor: 0,
        }
        vistos[d] = {}
      }
      const cp = String(r.getInt('codprod'))
      if (vistos[d][cp]) continue
      vistos[d][cp] = 1
      const qd = r.getFloat('qtd') || 0
      /* so' conta item com quantidade: e' a regua do N1 (item existente) */
      if (qd !== 0) porData[d].itens += 1
      porData[d].valor += r.getFloat('valor') || 0
    }
    if (lote.length < 1000) break
    pg++
  }

  const out = Object.keys(porData)
    .map(function (k) {
      return porData[k]
    })
    .sort(function (a, b) {
      return a.data < b.data ? 1 : a.data > b.data ? -1 : 0
    })

  try {
    console.log(
      '[periodos] estoque emp=' +
        empFiltro +
        ' -> ' +
        out.length +
        ' datas · ' +
        (pg + 1) +
        ' paginas · ' +
        (Date.now() - t0) +
        'ms',
    )
  } catch (_) {}

  return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
})
