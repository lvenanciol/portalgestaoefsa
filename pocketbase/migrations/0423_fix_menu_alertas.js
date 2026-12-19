/// <reference path="../pb_data/types.d.ts" />
/**
 * CORRIGE O MENU "GESTÃO ALERTAS" — 19/12/2026
 * ============================================
 * O DONO: "A Tela criada 'Gestão Alertas' não está visível na sidebar".
 *
 * CAUSA RAIZ (medida, não deduzida)
 * A migration 0422 criou o registro com `secao` VAZIA e sem tocar em `ativo`.
 * Como `ativo` nasce `false` no PocketBase quando não é setado, o registro
 * ficou assim:
 *     titulo=Gestão Alertas  rota=/alertas  ordem=0  ativo=False  secao=''
 *
 * E o `Sidebar.tsx` monta a árvore com:
 *     menusDb.filter((m) => m.secao === sec && m.ativo)
 * Ou seja: `secao` vazia não casa com nenhuma seção, e `ativo=false` derruba
 * de qualquer forma. O menu nunca teve chance de aparecer.
 *
 * Os demais itens de PLATAFORMA (IA Gemini Flash 12, Árvore de Menus 13,
 * Controle de Acessos 14, Configurações 15, Logomarcas 16) provam que a seção
 * certa é `PLATAFORMA` e que a próxima ordem livre é 17.
 *
 * IDEMPOTENTE: procura por `rota` e só ajusta os três campos.
 */
migrate(
  (app) => {
    const ROTA = '/alertas'
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: ROTA })
    } catch (_) {}

    if (!rec) {
      rec = new Record(app.findCollectionByNameOrId('menus'))
      rec.set('titulo', 'Gestão Alertas')
      rec.set('rota', ROTA)
      rec.set('icone', 'BellRing')
    }

    /* os três campos que faltavam */
    rec.set('secao', 'PLATAFORMA')
    rec.set('ativo', true)
    rec.set('ordem', 17)

    app.save(rec)
  },
  (app) => {
    /* reverter = esconder o item, não apagar: o registro pode ter ganhado
       ajustes de permissão depois */
    try {
      const rec = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: '/alertas' })
      if (rec) {
        rec.set('ativo', false)
        app.save(rec)
      }
    } catch (_) {}
  },
)
