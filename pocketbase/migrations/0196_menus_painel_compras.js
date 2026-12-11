/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0196 — PAINEL DE COMPRAS NO MENU (Fase 5, 10/12/2026)
//
// A coleção `menus` é superuser-only (create/update/delete = null), então o
// item da árvore SÓ entra por migração — foi assim com /cotacoes (mig 0192 do
// lote anterior) e é o único caminho que funciona.
//
// O Painel de Compras é visão de indicadores do MESMO módulo de permissão das
// cotações: quem vê cotações vê o painel. Não crio módulo novo para não
// fragmentar a alçada.
// ============================================================================
migrate(
  (app) => {
    // idempotente: não duplica se a rota já existir
    try {
      const ja = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      if (ja) {
        console.log('[menus] /painel-compras já existe')
        return
      }
    } catch (_) {
      /* não existe: segue para criar */
    }

    let paiId = ''
    let ordem = 6
    try {
      const pai = app.findFirstRecordByFilter('menus', 'rota = "/cotacoes"')
      paiId = pai.getString('pai_id') || ''
      ordem = (pai.getInt('ordem') || 5) + 1
    } catch (_) {
      console.log('[menus] /cotacoes não encontrado; criando na raiz')
    }

    const col = app.findCollectionByNameOrId('menus')
    const r = new Record(col)
    r.set('titulo', 'Painel de Compras')
    r.set('rota', '/painel-compras')
    r.set('icone', 'bar-chart-3')
    r.set('ordem', ordem)
    r.set('ativo', true)
    if (paiId) r.set('pai_id', paiId)
    app.save(r)
    console.log('[menus] /painel-compras criado')
  },
  (app) => {
    try {
      const r = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      app.delete(r)
    } catch (_) {}
  },
)
