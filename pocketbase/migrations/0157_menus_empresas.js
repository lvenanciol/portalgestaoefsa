/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// ITEM 7b DA SIDEBAR — emblemas das empresas por seção/menu
// 30/11/2026
//
// PEDIDO DO DONO:
//   "criar checkbox com os emblemas das empresas do grupo para marcar em quais
//    empresas a tela/seção deve ser exibida ao selecionar a 'empresa do grupo'
//    no dropdown da sidebar"
//
// COMO FUNCIONA
//   `empresas` é um JSON com a lista de ids da coleção `empresas`.
//     [] vazio  → a tela aparece em TODAS as empresas (padrão seguro:
//                 não esconder menu de ninguém sem intenção)
//     [ids...]  → a tela aparece só nas empresas marcadas
//
// POR QUE JSON E NÃO RELAÇÃO
//   A mesma razão de `tarefas.parceiros`: relação no PocketBase exigiria uma
//   tabela de junção para um dado que é lido sempre inteiro. JSON resolve e
//   já é o padrão usado nesta base.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('menus')
    } catch (_) {
      col = null
    }
    if (!col) return

    let tem = false
    for (const f of col.fields) {
      if (f.name === 'empresas') tem = true
    }
    if (!tem) {
      col.fields.add(new JSONField({ name: 'empresas', required: false, maxSize: 5000 }))
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('menus')
      col.fields.removeByName('empresas')
      app.save(col)
    } catch (_) {
      /* já não existe */
    }
  },
)
