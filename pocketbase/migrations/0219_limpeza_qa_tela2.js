/// <reference path="../pb_data/types.d.ts" />
// 0219 — remoção da conta temporária de validação (11/12/2026).
migrate(
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
      console.log('[qa-limpeza] conta temporária removida')
    } catch (_) {
      console.log('[qa-limpeza] conta já ausente')
    }
  },
  (app) => {
    console.log('[qa-limpeza] rollback: nada a recriar')
  },
)
