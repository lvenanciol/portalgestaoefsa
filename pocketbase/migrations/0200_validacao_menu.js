/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0200 — ACESSO TEMPORÁRIO SÓ PARA CONFERIR O MENU (10/12/2026)
// A 0196 falhou em silêncio (campo `pai_id` inexistente em `menus`). A 0199
// corrigiu, mas "migração applied" não prova efeito: preciso LER a coleção.
// Removido na 0201.
// ============================================================================
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_VALIDACAO_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) return
    const email = 'validacao.menu@pge.local'
    let rec = null
    try {
      rec = app.findAuthRecordByEmail('_pb_users_auth_', email)
    } catch (_) {
      rec = null
    }
    if (!rec) {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      rec = new Record(users)
      rec.setEmail(email)
    }
    rec.setPassword(senha)
    rec.setVerified(true)
    rec.set('name', 'VALIDACAO menu — remover')
    rec.set('ativo', true)
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: 'Admin' })
      rec.set('grupo_id', g.id)
    } catch (_) {}
    app.save(rec)
    console.log('[validacao] acesso de conferencia do menu pronto')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.menu@pge.local'))
    } catch (_) {}
  },
)
