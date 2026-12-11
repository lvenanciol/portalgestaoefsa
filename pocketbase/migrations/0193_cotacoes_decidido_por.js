/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0193 — DECISÃO DA COTAÇÃO: QUEM DECIDIU (10/12/2026)
//
// A trilha já guarda autor e data do EVENTO. Falta o campo que responde
// "quem é o responsável pela decisão desta cotação" sem varrer eventos.
// Serve para a tela de trilha mostrar a decisão vigente e para a regra de
// autorização do hook de aprovação (só o aprovador decide).
// ============================================================================
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes')
    const campos = col.fields
    let existe = false
    for (let i = 0; i < campos.length; i++) {
      if (campos[i].name === 'decidido_por') existe = true
    }
    if (!existe) {
      col.fields.add(
        new RelationField({
          name: 'decidido_por',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
      app.save(col)
      console.log('[cotacoes] campo decidido_por criado')
    } else {
      console.log('[cotacoes] campo decidido_por já existe')
    }
  },
  (app) => {
    console.log('[cotacoes] rollback não remove o campo (dado de auditoria)')
  },
)
