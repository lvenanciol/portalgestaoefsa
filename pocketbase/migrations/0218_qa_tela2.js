/// <reference path="../pb_data/types.d.ts" />
// 0218 — acesso temporário (2ª rodada de verificação da tela, 11/12/2026).
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_QA_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) {
      console.log('[qa2] secret ausente')
      return
    }
    const email = 'validacao.cotacoes@pge.local'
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
    rec.set('name', 'VALIDACAO tela — remover')
    rec.set('ativo', true)
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: 'Admin' })
      rec.set('grupo_id', g.id)
    } catch (_) {}
    app.save(rec)
    console.log('[qa2] pronto')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
    } catch (_) {}
  },
)
