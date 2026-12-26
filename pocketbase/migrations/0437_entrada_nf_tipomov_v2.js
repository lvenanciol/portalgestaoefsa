/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TIPMOV NA ENTRADA DE NF — CASAFRUTI (25/12/2026) — versão 2
//
// A 0436 foi marcada `applied` SEM criar a coluna: o guard usava
// `col.fields.getByName('tipomov')` dentro de try/catch e dava `return`
// quando a busca não achava — só que ela devolve `undefined` em vez de lançar.
// Migration já aplicada não roda de novo, então a correção vem em arquivo novo.
//
// TAREFA NOTIFY a: o alerta precisa distinguir ENTRADA de mercadoria
// (C compra, P produção, E entrada) de PEDIDO (O), FATURAMENTO (F), VENDA (V)
// e DEVOLUÇÃO (D). Sem isso, 86 dos 98 avisos de dez/2026 pareciam "custo sem
// NF" quando na verdade eram reajuste de cadastro.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
    if (!col) return
    let existe = false
    try {
      existe = !!col.fields.getByName('tipomov')
    } catch (_) {
      existe = false
    }
    if (existe) return
    col.fields.add(new TextField({ name: 'tipomov', required: false, max: 2 }))
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
      if (!col) return
      col.fields.removeByName('tipomov')
      app.save(col)
    } catch (_) {}
  },
)
