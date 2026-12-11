/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0215 — cotacoes_mensagens: campos created/updated (11/12/2026)
// ============================================================================
//
// DEFEITO MEDIDO (print do dono, "erro no rodapé da aba de mensagens"):
//   GET /api/collections/cotacoes_mensagens/records?...&sort=created  → 400
//   error: "Something went wrong while processing your request."
//
// CAUSA: a coleção foi criada na 0204 SEM os autodate `created`/`updated`.
// Toda consulta com `sort=created` (o painel ordena a conversa por data) é
// recusada pelo PocketBase — a coleção não tem a coluna. O painel engolia o
// erro no catch e a tela mostrava a mensagem vermelha no rodapé.
//
// CORREÇÃO: acrescenta os dois autodate e preenche as linhas já existentes
// (SQL, sem disparar hook) para que a ordenação funcione no histórico.
// ============================================================================
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes_mensagens')
    let temCreated = false
    let temUpdated = false
    for (const f of col.fields) {
      if (f.name === 'created') temCreated = true
      if (f.name === 'updated') temUpdated = true
    }
    if (!temCreated) {
      col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    }
    if (!temUpdated) {
      col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))
    }
    app.save(col)
    console.log('[0215] cotacoes_mensagens: created/updated garantidos')

    // linhas antigas: sem valor, o `sort=created` as joga para o fim/nulo
    try {
      app
        .db()
        .newQuery(
          "UPDATE cotacoes_mensagens SET created = strftime('%Y-%m-%d %H:%M:%fZ','now') " +
            'WHERE created IS NULL OR created = ""',
        )
        .execute()
    } catch (e) {
      console.log('[0215] backfill created: ' + String(e).slice(0, 140))
    }
    try {
      app
        .db()
        .newQuery(
          "UPDATE cotacoes_mensagens SET updated = created WHERE updated IS NULL OR updated = ''",
        )
        .execute()
    } catch (e) {
      console.log('[0215] backfill updated: ' + String(e).slice(0, 140))
    }
  },
  (app) => {
    console.log('[0215] rollback: campos mantidos (removê-los quebraria a ordenação)')
  },
)
