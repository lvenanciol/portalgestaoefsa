/// <reference path="../pb_data/types.d.ts" />
/**
 * MENU "GESTÃO ALERTAS" — seção Plataforma (19/12/2026)
 * ====================================================
 * O DONO: criar a tela "Gestão Alertas" dentro da seção "Plataforma".
 *
 * O menu é DATA-DRIVEN (coleção `menus`), então a tela entra aqui, não no
 * `Sidebar.tsx`. `ordem` 0 coloca antes de "Status Integrações" (que é 1).
 *
 * IDEMPOTENTE: se a migration rodar de novo (restore de versão), o registro
 * é atualizado em vez de duplicado. Chave natural = `rota`.
 */
migrate(
  (app) => {
    const ROTA = '/alertas'
    const col = app.findCollectionByNameOrId('menus')

    let rec = null
    try {
      rec = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: ROTA })
    } catch (_) {}
    if (!rec) rec = new Record(col)

    rec.set('titulo', 'Gestão Alertas')
    rec.set('rota', ROTA)
    rec.set('icone', 'BellRing')
    rec.set('ordem', 0)
    /**
     * SEM `pai`: o menu deste projeto é plano e o agrupamento visual vem da
     * seção de `ordem`. Criar um pai "Plataforma" aqui inventaria hierarquia
     * que o restante do menu não tem.
     */
    try {
      rec.set('pai', '')
    } catch (_) {}
    app.save(rec)
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('menus', 'rota = {:r}', { r: '/alertas' })
      if (rec) app.delete(rec)
    } catch (_) {}
  },
)
