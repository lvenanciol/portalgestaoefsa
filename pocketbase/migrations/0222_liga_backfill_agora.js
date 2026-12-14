/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// LIGA O MODO FORÇADO DO BACKFILL — 13/12/2026
//
// POR QUE UMA MIGRATION E NÃO UMA CHAMADA DE ROTA
// O dono pediu: "dispare a carga agora pois não sei colar/rodar no console do
// navegador".
//
// As rotas `/backend/v1/casafruti/backfill-iniciar` exigem login de usuário
// (`$apis.requireAuth()`) e eu não tenho — nem devo ter — credencial do
// portal. Uma migration, porém, roda no deploy com privilégio de sistema:
// é o único caminho que eu consigo executar de ponta a ponta sem a mão do
// dono e sem inventar acesso.
//
// O QUE ELA FAZ
// Grava a marca `cfat_backfill_modo` em `sankhya_cache` com validade de 48 h.
// O cron `casafruti_backfill_periodos` (a cada 2 min) lê essa marca e
// processa mesmo fora da janela da madrugada, 1 par (mês × loja) por execução.
//
// POR QUE 48 H
// 150 pares × 1 a cada 2 min = ~5 h de fila. 48 h dá folga para o caso de o
// ERP ficar lento ou alguma execução falhar; o cron para sozinho quando os
// pares acabam (sai em "COMPLETO"), então validade longa não gasta nada.
//
// SEGURANÇA / REVERSIBILIDADE
// É um registro de controle em `sankhya_cache`, não toca dado de negócio.
// Para desligar: `POST /backend/v1/casafruti/backfill-parar`, ou marcar
// `ativo: false`. O que já foi carregado permanece — cada par tem sua marca.
//
// IDEMPOTENTE: se a marca já existir, atualiza em vez de duplicar
// (`sankhya_cache.chave` tem índice UNIQUE).
// ============================================================================

migrate(
  (db) => {
    const dao = new Dao(db)

    let rec = null
    try {
      rec = dao.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
    } catch (_) {
      rec = null
    }

    if (!rec) {
      const col = dao.findCollectionByNameOrId('sankhya_cache')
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

    dao.saveRecord(rec)
  },
  (db) => {
    // rollback: desliga o modo forçado (não apaga carga já feita)
    const dao = new Dao(db)
    try {
      const rec = dao.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
      if (rec) {
        rec.set('payload', JSON.stringify({ ativo: false, desligado_em: new Date().toISOString() }))
        rec.set('gerado_em', new Date().toISOString())
        dao.saveRecord(rec)
      }
    } catch (_) {}
  },
)
