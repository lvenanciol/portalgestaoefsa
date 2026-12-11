/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0197 — ACESSO TEMPORÁRIO PARA PROVAR A FASE 5 (10/12/2026)
// Senha de $secrets (nunca no repositório). Removido na migração seguinte.
// ============================================================================
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_VALIDACAO_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) {
      console.log('[validacao] secret ausente — nada criado')
      return
    }
    const email = 'validacao.fase5@pge.local'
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
    rec.set('name', 'VALIDACAO fase5 — remover')
    rec.set('ativo', true)
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: 'Admin' })
      rec.set('grupo_id', g.id)
    } catch (_) {}
    app.save(rec)
    console.log('[validacao] acesso da Fase 5 pronto')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.fase5@pge.local'))
    } catch (_) {}
  },
)
