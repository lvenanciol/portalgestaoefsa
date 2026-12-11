/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0213 — SENHA CONHECIDA PARA O ACESSO DE VALIDAÇÃO (11/12/2026)
// ============================================================================
// A 0212 criou a conta lendo PGE_VALIDACAO_PASS, cujo valor não está à mão.
// Aqui a senha é redefinida a partir de PGE_QA_PASS (secret criado só para
// esta validação e apagado junto com a conta na 0214).
// ============================================================================
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_QA_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) {
      console.log('[qa-centro] PGE_QA_PASS ausente — senha não alterada')
      return
    }
    const rec = app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local')
    rec.setPassword(senha)
    rec.setVerified(true)
    app.save(rec)
    console.log('[qa-centro] senha de validação redefinida')
  },
  (app) => {
    console.log('[qa-centro] rollback: nada a desfazer')
  },
)
