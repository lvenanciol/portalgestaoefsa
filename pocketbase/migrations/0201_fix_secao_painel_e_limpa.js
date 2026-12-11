/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0201 — CONSERTA A SEÇÃO DO PAINEL DE COMPRAS (10/12/2026)
//
// DEFEITO MEDIDO: a 0199 criou `/painel-compras` com `secao = ""`. O item de
// referência /cotacoes tem `secao = "OPERAÇÃO"`, mas a leitura caiu no fallback
// e gravou vazio. Item com seção vazia NÃO entra na árvore da sidebar: o
// painel existia por URL e continuava invisível — exatamente o defeito que a
// Fase 5 tinha de fechar.
//
// Aqui copio a seção do /cotacoes e confirmo no log, porque "migração applied"
// não prova efeito (lição deste projeto).
//
// O acesso temporário de conferência é removido na 0202, DEPOIS da prova.
// ============================================================================
migrate(
  (app) => {
    try {
      let secaoRef = 'OPERAÇÃO'
      try {
        const ref = app.findFirstRecordByFilter('menus', 'rota = "/cotacoes"')
        const s = String(ref.getString('secao') || '')
        if (s) secaoRef = s
      } catch (_) {}
      const painel = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      painel.set('secao', secaoRef)
      painel.set('ordem', 6)
      painel.set('ativo', true)
      app.save(painel)
      const conf = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      console.log(
        '[menus] painel: secao=' +
          conf.getString('secao') +
          ' ordem=' +
          conf.getInt('ordem') +
          ' ativo=' +
          conf.getBool('ativo'),
      )
    } catch (err) {
      console.log('[menus] falhou: ' + String(err).slice(0, 160))
    }
  },
  (app) => {
    console.log('[menus] rollback não altera a seção')
  },
)
