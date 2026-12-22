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
    /**
     * FONTE: `casafruti_estoque_hist` — 22/12/2026 (PENDENCIA 2).
     * A tabela antiga (`estoque_resumo`) tem indice unico por competencia e
     * so cabia UMA data por mes; a loja tem contagem no meio do mes e
     * fechamento no fim. O historico guarda uma linha por (loja, data, tipo).
     */
    let filtro = "tipo_estoque = 'contagem'"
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

  /* ---------------- ESTOQUE: a mesma fonte do N1 ---------------- */
  /**
   * POR QUE AQUI NAO AGREGO `casafruti_estoque_periodo`
   * ===================================================
   * Eu tentei, e nao fecha com o N1. MEDIDO na emp 1, 21/12/2026:
   *   agregando periodo seq=1 .......... 4.575 itens · R$ 1.065.936,45
   *   o N1 do card Estoques mostra ..... 4.709 itens · R$   576.299,10
   * A tabela local tem a MESMA data em duas competencias e as linhas de
   * seq=1 nao sao a copia de apuracao que o N1 le (o ERP tem 4.709
   * produtos em seq=2 nessa data e 4.644 em seq=1).
   *
   * A fonte que fecha com o N1 e' `casafruti_estoque_resumo`: para a emp 1
   * em 202611 ela guarda 4.709 itens e R$ 576.292,71 — e o N1 mostra
   * R$ 576.299,10 (a diferenca de R$ 6,39 e' o `sem_valor` do rodape).
   *
   * ESCOPO HONESTO: o resumo guarda de 5 a 6 linhas por loja (as
   * competencias que a carga fechou), nao as 28-51 datas que o ERP tem.
   * A lista "todos" mostra o que existe na base, com o tipo de cada linha
   * — nunca inventa periodo. Ampliar a cobertura e' trabalho de CARGA.
   */
  let filtro = "tipo_estoque = 'mensal'"
  if (soEmp) filtro += ' && codemp = ' + empFiltro
  let linhas = []
  try {
    linhas = $app.findRecordsByFilter('casafruti_estoque_hist', filtro, 'codemp,-data_ref', 2000, 0)
  } catch (err) {
    try {
      console.log('[periodos] estoque falhou: ' + String(err).slice(0, 160))
    } catch (_) {}
    return e.json(502, { ok: false, erro: 'periodos estoque: ' + String(err) })
  }

  const out = []
  for (const r of linhas || []) {
    out.push({
      codemp: r.getInt('codemp'),
      periodo: String(r.getString('periodo') || ''),
      data: String(r.get('data_ref') || '').slice(0, 10),
      itens: r.getFloat('itens') || 0,
      valor: r.getFloat('valor') || 0,
      valor_negativo: r.getFloat('valor_negativo') || 0,
      linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
      origem: String(r.getString('tipo_estoque') || ''),
    })
  }

  try {
    console.log('[periodos] estoque emp=' + (empFiltro || 'todas') + ' -> ' + out.length)
  } catch (_) {}

  return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
})
