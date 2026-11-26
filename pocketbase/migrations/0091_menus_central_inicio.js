// ============================================================================
// 0091 — MENUS: campo `central` e `inicio`
//
// CONTEXTO (26/11/2026)
// O dono pediu que as telas Início e Central de Controle do PGE sigam o mesmo
// conceito do painel admin do Foldbox:
//
//   • INÍCIO  → mostra as telas agrupadas por seção (cards por seção, com
//     ícone + nome de cada tela). É a vitrine de navegação.
//   • CENTRAL DE CONTROLE → mostra SÓ as telas marcadas com o checkbox
//     "central" na Árvore de Menus. É o que a pessoa usa todo dia.
//
// Para isso a coleção `menus` precisa de dois marcadores por tela:
//   - `central`  → aparece na Central de Controle
//   - `inicio`   → aparece no Início
//
// Os dois nascem FALSE: nenhuma tela ganha destaque sem alguém marcar. A tela
// Árvore de Menus passa a exibir as duas colunas de checkbox.
//
// JSVM: usa `new BoolField({...})` — instância de campo, nunca objeto simples.
// Objeto simples lança e a migração registra "applied" SEM criar o campo (erro
// que já custou uma rodada inteira neste projeto).
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('menus')
    let mudou = false

    if (!col.fields.getByName('central')) {
      col.fields.add(
        new BoolField({
          name: 'central',
          required: false,
        }),
      )
      mudou = true
    }
    if (!col.fields.getByName('inicio')) {
      col.fields.add(
        new BoolField({
          name: 'inicio',
          required: false,
        }),
      )
      mudou = true
    }

    if (mudou) app.save(col)
  },
  (app) => {
    // rollback: remove os dois campos
    try {
      const col = app.findCollectionByNameOrId('menus')
      col.fields.removeByName('central')
      col.fields.removeByName('inicio')
      app.save(col)
    } catch (_) {}
  },
)
