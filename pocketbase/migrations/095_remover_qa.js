/// <reference path="../pb_data/types.d.ts" />
// 095 — REMOVE O USUÁRIO TEMPORÁRIO DE QA (11/12/2026)
// A 094 criou qa.cotacoes@extrafruti.com.br só para provar as rotas de
// cotação por API. Esta migração o apaga e o secret QA_TMP_PWD deve ser
// removido em seguida (nenhuma credencial de teste fica no projeto).
migrate(
  (app) => {
    let removidos = 0
    try {
      const r = app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br')
      app.delete(r)
      removidos++
    } catch (_) {}
    try {
      const r2 = app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br')
      if (r2) {
        app.delete(r2)
        removidos++
      }
    } catch (_) {}
    console.log('[095-qa] usuario temporario removido: ' + removidos)
  },
  (app) => {
    console.log('[095-qa] rollback sem efeito (usuario de teste nao deve voltar)')
  },
)
