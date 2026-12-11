/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0217 — LIMPEZA DA VALIDAÇÃO DA EDIÇÃO DE COTAÇÕES (11/12/2026)
// ============================================================================
// 1) devolve a cotação COT-2026-0001 ao estado anterior (valor estimado vazio,
//    que era o que o dono tinha; o teste gravou 1.234,56 de propósito);
// 2) remove a conta temporária de validação.
// O secret PGE_QA_PASS é apagado pela ferramenta de secrets em seguida.
// ============================================================================
migrate(
  (app) => {
    try {
      const cot = app.findFirstRecordByFilter('cotacoes', "numero = 'COT-2026-0001'")
      if (cot) {
        cot.set('valor_estimado', 0)
        app.save(cot)
        console.log('[qa-edicao] valor estimado restaurado para 0')
      }
    } catch (_e) {
      console.log('[qa-edicao] cotação não encontrada')
    }

    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
      console.log('[qa-edicao] conta temporária removida')
    } catch (_) {
      console.log('[qa-edicao] conta já ausente')
    }
  },
  (app) => {
    console.log('[qa-edicao] rollback: nada a recriar')
  },
)
