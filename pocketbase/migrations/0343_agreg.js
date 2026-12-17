/// <reference path="../pb_data/types.d.ts" />
/**
 * AGREGADO INCREMENTAL DO ESTOQUE — 17/12/2026
 * ============================================
 * O problema medido: somar ~50 mil linhas de `casafruti_estoque_periodo` em
 * JS, na LEITURA, dá HTTP 504 em 120 s. Não cabe no tempo do request.
 *
 * A saída: o agregado nasce na CARGA, que já tem `qtd`, `custo` e `valor` de
 * cada produto em memória. A carga roda por FAIXA de CODPROD (8 faixas por
 * loja), então cada faixa soma o seu pedaço e ACUMULA no agregado da loja.
 *
 * A coleção guarda, por (periodo, codemp, tipo_estoque):
 *   valor, itens, linhas_sem_custo, data_ref, faixas_somadas
 *
 * `faixas_somadas` é uma máscara dos índices de faixa já contados: se uma
 * faixa for recarregada, ela SUBSTITUI o pedaço anterior em vez de somar duas
 * vezes. Sem isso, rodar o cron de novo dobraria o valor.
 */
migrate(
  function (app) {
    const nome = 'casafruti_estoque_agregado'
    try {
      app.findCollectionByNameOrId(nome)
      return
    } catch (_) {}
    const c = new Collection({
      name: nome,
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    c.fields.add(new TextField({ name: 'periodo', required: true, max: 10 }))
    c.fields.add(new NumberField({ name: 'codemp', required: true }))
    c.fields.add(new TextField({ name: 'tipo_estoque', max: 20 }))
    c.fields.add(new NumberField({ name: 'valor' }))
    c.fields.add(new NumberField({ name: 'itens' }))
    c.fields.add(new NumberField({ name: 'linhas_sem_custo' }))
    c.fields.add(new TextField({ name: 'data_ref', max: 20 }))
    c.fields.add(new TextField({ name: 'faixas', max: 500 }))
    c.fields.add(new TextField({ name: 'por_faixa', max: 4000 }))
    c.addIndex('idx_estoque_agregado', true, 'periodo, codemp, tipo_estoque', '')
    app.save(c)
  },
  function (app) {},
)
