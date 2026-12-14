/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// LIGA O MODO FORÇADO DO BACKFILL — 13/12/2026
//
// POR QUE UMA MIGRATION E NÃO UMA CHAMADA DE ROTA
// O dono pediu: "dispare a carga agora pois não sei colar/rodar no console do
// navegador". As rotas `/backend/v1/casafruti/backfill-iniciar` exigem login
// de usuário, e eu não tenho — nem devo ter — credencial do portal.
// Uma migration roda no deploy com privilégio de sistema: é o único caminho
// que eu executo de ponta a ponta sem a mão do dono.
//
// O QUE ELA FAZ
// Grava a marca `cfat_backfill_modo` em `sankhya_cache` com validade de 48 h.
// O cron `casafruti_backfill_periodos` (a cada 2 min) lê essa marca e
// processa mesmo fora da janela da madrugada, 1 par (mês × loja) por execução.
//
// 48 H PORQUE: 150 pares × 1 a cada 2 min ≈ 5 h de fila. A folga cobre ERP
// lento e execuções que falham. O cron para sozinho ao esgotar ("COMPLETO"),
// então validade longa não gasta nada.
//
// REVERSÍVEL: é um registro de controle, não toca dado de negócio.
// Desligar = marcar `ativo: false` (rota backfill-parar ou o rollback abaixo).
// O que já foi carregado permanece: cada par tem sua própria marca.
//
// IDEMPOTENTE: `sankhya_cache.chave` tem índice UNIQUE — a execução reaproveita
// o registro existente em vez de duplicar.
//
// NOTA DE API: a versão do PocketBase deste projeto NÃO expõe `Dao` em
// migration (o primeiro deploy falhou com "Dao is not defined"). Usa-se `$app`.
// ============================================================================

migrate(
  (app) => {
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
    } catch (_) {
      rec = null
    }

    if (!rec) {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      rec = new Record(col)
      rec.set('chave', 'cfat_backfill_modo')
    }

    const agora = new Date()
    const expira = new Date(agora.getTime() + 48 * 3600 * 1000)

    rec.set(
      'payload',
      JSON.stringify({
        ativo: true,
        expira: expira.toISOString(),
        ligado_em: agora.toISOString(),
        horas: 48,
        origem: 'migration 0222',
      }),
    )
    rec.set('gerado_em', agora.toISOString())
    rec.set('status', 'ok')

    app.save(rec)
  },
  (app) => {
    // rollback: desliga o modo forçado (não apaga carga já feita)
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
      if (rec) {
        rec.set('payload', JSON.stringify({ ativo: false, desligado_em: new Date().toISOString() }))
        rec.set('gerado_em', new Date().toISOString())
        app.save(rec)
      }
    } catch (_) {}
  },
)
