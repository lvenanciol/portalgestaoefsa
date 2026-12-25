/// <reference path="../pb_data/types.d.ts" />

/**
 * SEÇÃO "CADASTROS" + TELA "CADASTRO DE LOJAS" — 25/12/2026
 * =========================================================
 * ITEM (a) e (b) DO DONO:
 *   "a) Crie seção 'CADASTROS' acima da seção 'gestão'"
 *   "b) Dentro da seção 'cadastros' crie tela 'cadastro lojas' com 2 abas,
 *       aba CASAFRUTI com os dados das lojas CASAFRUTI e ABA EXTRAFRUTI com
 *       subabas CARONE, EXTRABOM e DISTRIBUIÇÃO"
 *
 * O MENU É DATA-DRIVEN
 * --------------------
 * A Sidebar lê a coleção `menus` (secao, ordem, rota, titulo, icone, ativo).
 * A seção só existe se houver pelo menos uma tela dentro dela — por isso
 * esta migration cria o registro da tela junto; sem ele, "CADASTROS" não
 * apareceria.
 *
 * ORDEM: `ordem = 0` na tela. A Sidebar ordena as seções por
 * `ordemSecoes` (lista fixa em `Sidebar.tsx`, que já recebeu 'CADASTROS' no
 * topo) e, dentro da seção, por `menus.ordem`. O `0` garante que a tela seja
 * o primeiro item da seção mesmo se outra for criada depois com ordem 1.
 *
 * IDEMPOTENTE: se a tela já existir (mesma rota), não duplica — só garante
 * seção, ordem e ativo.
 */
migrate(
  (app) => {
    const ROTA = '/cadastros/lojas'
    const TITULO = 'Cadastro Lojas'
    const SECAO = 'CADASTROS'

    let existente = null
    try {
      existente = app.findFirstRecordByFilter('menus', "rota = '" + ROTA + "'")
    } catch (_) {
      existente = null
    }

    if (existente) {
      existente.set('secao', SECAO)
      existente.set('titulo', TITULO)
      existente.set('ordem', 0)
      existente.set('icone', 'building')
      existente.set('ativo', true)
      app.save(existente)
      console.log('[0431] menu ' + ROTA + ' atualizado na seção ' + SECAO)
      return
    }

    const col = app.findCollectionByNameOrId('menus')
    const reg = new Record(col)
    reg.set('secao', SECAO)
    reg.set('titulo', TITULO)
    reg.set('rota', ROTA)
    reg.set('ordem', 0)
    reg.set('icone', 'building')
    reg.set('ativo', true)
    app.save(reg)
    console.log('[0431] menu ' + ROTA + ' criado na seção ' + SECAO)
  },
  (app) => {
    try {
      const reg = app.findFirstRecordByFilter('menus', "rota = '/cadastros/lojas'")
      if (reg) app.delete(reg)
    } catch (_) {}
  },
)
