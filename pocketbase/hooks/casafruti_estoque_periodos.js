/// <reference path="../pb_data/types.d.ts" />
/**
 * PERIODOS DE ESTOQUE E INVENTARIO — TAREFAS INVTR e STOCK, 21/12/2026
 * ===================================================================
 * O DONO pediu, no nivel 1 dos cards Inventario e Estoques, uma coluna
 * "todos" com icone que abre TODOS os periodos da loja (todos os anos),
 * no mesmo layout do N1, uma linha por periodo.
 *
 * A REGRA DA COLUNA (definida pelo dono em 21/12/2026):
 *   `TGFCTE.SEQUENCIA = 1`  -> ESTOQUE MENSAL      -> card Estoques
 *   `TGFCTE.SEQUENCIA > 1`  -> CONTAGEM / INVENTARIO -> card Inventario
 *
 * O QUE ESTA ROTA FAZ
 * Le a tabela local `casafruti_estoque_resumo`, que ja tem uma linha por
 * (loja, competencia, tipo) com itens e valor — as MESMAS colunas que o N1
 * mostra. Nao recalcula nada e nao vai ao ERP: e' leitura de indice.
 *
 * PARAMETROS
 *   tipo = inventario | estoque   (inventario -> SEQUENCIA > 1; estoque -> = 1)
 *   empresa = codemp (opcional; sem ele devolve todas as lojas)
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-periodos', (e) => {
  const auth = e.auth
  if (!auth) return e.unauthorizedError('Autenticacao obrigatoria.')

  const q = e.requestInfo().query || {}
  const tipo = String(q.tipo || 'inventario').trim()
  const empFiltro = String(q.empresa || '').trim()

  /**
   * O "tipo_estoque" gravado na tabela separa as duas leituras:
   *   'inventario' -> contagem (SEQUENCIA > 1)
   *   'atual'      -> saldo do dia (nao e' o estoque mensal)
   * O estoque MENSAL vem de `casafruti_estoque_periodo` com sequencia = 1,
   * e a tabela de resumo guarda isso como `tipo_estoque = 'mensal'` quando
   * a carga roda o fechamento. Para nao depender do rotulo, filtro pelo
   * que existe: inventario usa 'inventario' e estoque usa tudo que NAO for
   * 'atual' nem 'inventario'.
   */
  let filtro = ''
  if (tipo === 'inventario') {
    filtro = "tipo_estoque = 'inventario'"
  } else {
    filtro = "tipo_estoque != 'inventario' && tipo_estoque != 'atual'"
  }
  if (/^\d+$/.test(empFiltro)) filtro += ' && codemp = ' + empFiltro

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
      console.log('[periodos] falhou: ' + String(err).slice(0, 160))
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
      valor_negativo: r.getFloat('valor_negativo') || 0,
      qtd_negativa: r.getFloat('qtd_negativa') || 0,
      linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
    })
  }

  try {
    console.log(
      '[periodos] tipo=' +
        tipo +
        ' emp=' +
        (empFiltro || 'todas') +
        ' -> ' +
        out.length +
        ' linhas',
    )
  } catch (_) {}

  return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
})
