/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TIPONF NA ENTRADA DE NF — CASAFRUTI (25/12/2026)
//
// TAREFA NOTIFY a, 2ª rodada: "Como AINDA existe atualização de custo sem vir
// de NF de Entrada e sem qtd no item da NF?"
//
// O filtro aceitava qualquer TIPMOV em C/P/E, mas há dois TIPMOV='C' que NÃO
// são nota fiscal — são saldo digitado no ERP:
//   TOP 1500  ENTRADA - AJUSTE DE ESTOQUE - ACERTO KG
//   TOP 1200  ENTRADA - AJUSTE DE ESTOQUE (CONFERENCIA)
//
// Dos 30 avisos de dez/2026, SETE eram TOP 1500. A coluna guarda 'S' (é nota)
// ou 'N' (é ajuste de estoque) para a leitura só aceitar nota de verdade.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
    if (!col) return
    /* getByName devolve undefined quando nao existe; so o !! diz a verdade */
    let existe = false
    try {
      existe = !!col.fields.getByName('tiponf')
    } catch (_) {
      existe = false
    }
    if (existe) return
    col.fields.add(new TextField({ name: 'tiponf', required: false, max: 1 }))
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
      if (!col) return
      col.fields.removeByName('tiponf')
      app.save(col)
    } catch (_) {}
  },
)
