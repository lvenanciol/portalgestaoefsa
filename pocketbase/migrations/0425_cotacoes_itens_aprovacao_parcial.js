/// <reference path="../pb_data/types.d.ts" />
/**
 * APROVAÇÃO PARCIAL DE ITENS — item c do dono, 22/12/2026
 * ======================================================
 * O DONO: "permitir aprovar itens parciais da cotação".
 *
 * O QUE FALTAVA: `cotacoes_itens` tinha quantidade, unidade e valor estimado,
 * mas NENHUM campo de decisão por item. A aprovação era sempre da cotação
 * inteira (`cotacoes.status`), então um item caro não podia ser recusado sem
 * recusar tudo.
 *
 * CAMPOS NOVOS em `cotacoes_itens`:
 *   aprovacao_item -> 'pendente' | 'aprovado' | 'reprovado'  (default pendente)
 *   aprovado_em    -> data/hora da decisão do item
 *   aprovado_por   -> quem decidiu
 *   motivo_item    -> justificativa da recusa do item
 *
 * A cotação continua com o status geral; o item ganha o seu. Uma cotação
 * pode ser aprovada com itens reprovados — o total aprovado passa a ser a
 * soma apenas dos itens aprovados.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes_itens')
    if (!col.fields.getByName('aprovacao_item')) {
      col.fields.add(
        new SelectField({
          name: 'aprovacao_item',
          required: false,
          maxSelect: 1,
          values: ['pendente', 'aprovado', 'reprovado'],
        }),
      )
    }
    if (!col.fields.getByName('aprovado_em')) {
      col.fields.add(new DateField({ name: 'aprovado_em', required: false }))
    }
    if (!col.fields.getByName('aprovado_por')) {
      col.fields.add(
        new RelationField({
          name: 'aprovado_por',
          required: false,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('users').id,
          cascadeDelete: false,
        }),
      )
    }
    if (!col.fields.getByName('motivo_item')) {
      col.fields.add(new TextField({ name: 'motivo_item', required: false, max: 1000 }))
    }
    app.save(col)
    console.log('[cotacoes_itens] aprovacao por item adicionada')
  },
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes_itens')
    for (const nome of ['aprovacao_item', 'aprovado_em', 'aprovado_por', 'motivo_item']) {
      const f = col.fields.getByName(nome)
      if (f) col.fields.removeByName(nome)
    }
    app.save(col)
  },
)
