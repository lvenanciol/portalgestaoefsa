/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 092 — MENUS: item "Cotações" na árvore (10/12/2026)
// ============================================================================
//
// POR QUE ESTA MIGRATION EXISTE
// -----------------------------
// O dono marcou as permissões de Cotações no Controle de Acessos e a tela NÃO
// apareceu na sidebar. Duas causas, e esta é a segunda:
//
//   1. (corrigida na 091) eu havia posto `cotacoes` em MODULOS_EXPLICITOS,
//      que exige uma chave `permissoes.cotacoes` que a matriz nunca grava.
//
//   2. A SIDEBAR É A ÁRVORE DE MENUS. O código do Sidebar diz, com todas as
//      letras (comentário de 28/11/2026): "se a coleção `menus` tem registros,
//      ela manda sozinha — nome, ordem, seção e visibilidade (`ativo`). O
//      código serve apenas para resolver o ÍCONE e como fallback".
//
//      Medido: a coleção `menus` tem 33 registros e a seção OPERAÇÃO tem
//      Atas (1), Documentos (2), Tarefas (4) e Projetos (7). NÃO havia linha
//      para /cotacoes — então, por mais que o item esteja em `navSections` no
//      código, ele é descartado.
//
// POR QUE VIA MIGRATION E NÃO PELA API: `menus` tem createRule/updateRule =
// null (só superuser). A rota normal devolve 403 "Only superusers can perform
// this action." A migration roda como superuser.
//
// ORDEM 5: entra entre Tarefas (4) e Projetos (7), mantendo a sequência
// existente sem renumerar nada.
// ============================================================================

migrate(
  (app) => {
    const TITULO = 'Cotações'
    const ROTA = '/cotacoes'
    const SECAO = 'OPERAÇÃO'

    // Idempotente: se já existe a rota, não duplica.
    let existente = null
    try {
      existente = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: ROTA })
    } catch (_) {
      existente = null
    }

    if (existente) {
      // Garante que está ativo e na seção certa, sem sobrescrever nome/ordem
      // que o dono possa ter ajustado pela Árvore de Menus.
      let mudou = false
      if (!existente.getBool('ativo')) {
        existente.set('ativo', true)
        mudou = true
      }
      if (!existente.getString('secao')) {
        existente.set('secao', SECAO)
        mudou = true
      }
      if (!existente.getString('titulo')) {
        existente.set('titulo', TITULO)
        mudou = true
      }
      if (mudou) app.save(existente)
      console.log('[092-menus] /cotacoes ja existia — ajustado sem duplicar')
      return
    }

    const col = app.findCollectionByNameOrId('menus')
    const rec = new Record(col)
    rec.set('titulo', TITULO)
    rec.set('rota', ROTA)
    rec.set('secao', SECAO)
    rec.set('ordem', 5)
    rec.set('icone', 'file-text')
    rec.set('ativo', true)
    app.save(rec)

    console.log('[092-menus] item /cotacoes criado em OPERAÇÃO (ordem 5)')

    // Conferência: mostra a seção inteira
    try {
      const lista = app.findRecordsByFilter(
        'menus',
        'secao = {:s} && ativo = true',
        'ordem',
        50,
        0,
        { s: SECAO },
      )
      for (const m of lista) {
        console.log(
          '[092-menus] ' +
            String(m.getInt('ordem')) +
            ' | ' +
            m.getString('titulo') +
            ' | ' +
            m.getString('rota'),
        )
      }
    } catch (_) {}
  },

  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: '/cotacoes' })
      app.delete(rec)
      console.log('[092-menus] rollback: item /cotacoes removido')
    } catch (_) {
      console.log('[092-menus] rollback: nada a remover')
    }
  },
)
