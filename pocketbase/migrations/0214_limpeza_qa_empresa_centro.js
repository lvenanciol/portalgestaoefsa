/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0214 — LIMPEZA DA VALIDAÇÃO EMPRESA/CENTRO (11/12/2026)
// ============================================================================
//
// 1) devolve a cotação COT-2026-0001 ao estado em que o dono a deixou
//    (centro de resultado vazio — foi preenchido só para provar a persistência);
// 2) remove a conta temporária validacao.cotacoes@pge.local.
//
// O secret PGE_QA_PASS é apagado pela ferramenta de secrets logo depois.
// ============================================================================
migrate(
  (app) => {
    try {
      const cot = app.findFirstRecordByFilter('cotacoes', "numero = 'COT-2026-0001'")
      if (cot) {
        cot.set('centro_resultado', '')
        cot.set('centro_resultado_codigo', '')
        app.save(cot)
        console.log('[qa-centro] cotação de teste restaurada (centro vazio)')
      }
    } catch (_e) {
      console.log('[qa-centro] cotação de teste não encontrada')
    }

    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
      console.log('[qa-centro] conta temporária removida')
    } catch (_) {
      console.log('[qa-centro] conta temporária já ausente')
    }
  },
  (app) => {
    console.log('[qa-centro] rollback: nada a recriar')
  },
)
