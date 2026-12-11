/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0192 — REMOÇÃO DO ACESSO TEMPORÁRIO DE VALIDAÇÃO (10/12/2026)
//
// O usuário `validacao.cotacoes@pge.local` existiu só para a prova de tela da
// Fase 3 (comparativo). Foi criado pela migração 0191, usou o secret
// PGE_VALIDACAO_PASS e NÃO deve sobreviver a esta rodada.
//
// Esta migração remove o usuário. O secret é apagado em seguida pela
// ferramenta de secrets — nenhum dos dois volta num rollback.
// ============================================================================
migrate(
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
      console.log('[validacao] usuário temporário removido')
    } catch (_) {
      console.log('[validacao] usuário temporário já ausente')
    }
  },
  (app) => {
    console.log('[validacao] rollback não recria acesso')
  },
)
