/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0202 — REMOÇÃO DO ACESSO TEMPORÁRIO DE CONFERÊNCIA (10/12/2026)
// Criado pela 0200 só para LER a coleção `menus` e provar que o item
// /painel-compras entrou com secao='OPERAÇÃO' (a 0199 gravou vazio e o item
// ficava invisível na sidebar). Removido aqui.
// ============================================================================
migrate(
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.menu@pge.local'))
      console.log('[validacao] acesso de conferência removido')
    } catch (_) {
      console.log('[validacao] acesso de conferência já ausente')
    }
  },
  (app) => {
    console.log('[validacao] rollback não recria acesso')
  },
)
