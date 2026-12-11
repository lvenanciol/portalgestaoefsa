/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0195 — REMOÇÃO DOS ACESSOS TEMPORÁRIOS DA FASE 4 (10/12/2026)
//
// Criados pela 0194 só para provar a alçada (aprovador × solicitante).
// Removidos aqui; o secret PGE_VALIDACAO_PASS é apagado na sequência.
// Nenhum dos dois deve sobreviver a esta rodada.
// ============================================================================
migrate(
  (app) => {
    const emails = ['validacao.cotacoes@pge.local', 'validacao.solicitante@pge.local']
    for (let i = 0; i < emails.length; i++) {
      try {
        app.delete(app.findAuthRecordByEmail('_pb_users_auth_', emails[i]))
        console.log('[validacao] removido: ' + emails[i])
      } catch (_) {
        console.log('[validacao] ausente: ' + emails[i])
      }
    }
    // higiene: nada de e-mail de teste pendente na fila
    try {
      const pend = app.findRecordsByFilter(
        'emails_fila',
        "modelo = 'cotacao_decisao' && status = 'pendente'",
        '',
        100,
        0,
      )
      for (let j = 0; j < pend.length; j++) {
        const para = String(pend[j].getString('para') || '')
        if (para.indexOf('@pge.local') >= 0) app.delete(pend[j])
      }
      console.log('[validacao] fila de teste limpa')
    } catch (_) {}
  },
  (app) => {
    console.log('[validacao] rollback não recria acesso')
  },
)
