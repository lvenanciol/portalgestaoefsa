/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0198 — REMOÇÃO DO ACESSO TEMPORÁRIO DA FASE 5 (10/12/2026)
// Criado pela 0197 só para provar o Painel de Compras e a aba do Projeto.
// Removido aqui; o secret PGE_VALIDACAO_PASS é apagado na sequência.
// ============================================================================
migrate(
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.fase5@pge.local'))
      console.log('[validacao] fase5 removido')
    } catch (_) {
      console.log('[validacao] fase5 já ausente')
    }
    // higiene: nenhum e-mail de teste na fila
    try {
      const pend = app.findRecordsByFilter('emails_fila', 'status = "pendente"', '', 200, 0)
      for (let i = 0; i < pend.length; i++) {
        const para = String(pend[i].getString('para') || '')
        if (para.indexOf('@pge.local') >= 0) app.delete(pend[i])
      }
    } catch (_) {}
  },
  (app) => {
    console.log('[validacao] rollback não recria acesso')
  },
)
