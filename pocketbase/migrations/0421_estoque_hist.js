/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — HISTORICO DE ESTOQUE POR DATA — 22/12/2026 (PENDENCIA 2)
 * ===================================================================
 * POR QUE UMA TABELA PROPRIA
 * --------------------------
 * `casafruti_estoque_resumo` tem indice unico em (codemp, periodo,
 * tipo_estoque) e `periodo` aceita 6 caracteres — nao cabe mais de uma
 * data por competencia. Medido: a emp 1 tem 25 datas em 12 meses e 26 no
 * total, varias no MESMO mes (contagem no meio + fechamento no fim).
 *
 * Aqui a chave e' (codemp, data_ref, tipo_estoque), que aceita quantas
 * datas a loja tiver. Uma linha por (loja, data, tipo), com itens e valor
 * JA' SOMADOS pelo ERP — e' o que as listas "todos" mostram.
 *
 * `tipo_estoque`:
 *   'mensal'   -> a data tem sequencia 1 pura (fechamento do mes)
 *   'contagem' -> a data tem sequencia > 1 (contagem fisica)
 *
 * A regra do custo e' a oficial do projeto:
 *   MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) com
 *   DTATUAL <= DTCONTAGEM — a mesma de `casafruti_custo`.
 */
migrate(
  (app) => {
    const col = new Collection({
      type: 'base',
      name: 'casafruti_estoque_hist',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'codemp', type: 'number', required: true, min: 0 },
        { name: 'data_ref', type: 'text', required: true, max: 10 },
        { name: 'periodo', type: 'text', max: 6 },
        { name: 'tipo_estoque', type: 'text', required: true, max: 20 },
        { name: 'itens', type: 'number', min: 0 },
        { name: 'valor', type: 'number' },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cfsa_est_hist_unico ON casafruti_estoque_hist (codemp, data_ref, tipo_estoque)',
        'CREATE INDEX idx_cfsa_est_hist_busca ON casafruti_estoque_hist (codemp, data_ref)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_hist')
      app.delete(col)
    } catch (_) {}
  },
)
