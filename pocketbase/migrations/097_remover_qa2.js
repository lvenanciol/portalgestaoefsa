/// <reference path="../pb_data/types.d.ts" />
// 097 — remove o usuário temporário de QA criado na 096 (11/12/2026).
migrate(
  (app) => {
    let n = 0
    try {
      app.delete(app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br'))
      n++
    } catch (_) {}
    console.log('[097-qa] removidos: ' + n)
  },
  (app) => {
    console.log('[097-qa] rollback sem efeito')
  },
)
