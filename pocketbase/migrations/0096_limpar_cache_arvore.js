// ============================================================================
// 0096 — Limpa o cache da árvore de grupos
//
// CONTEXTO (27/11/2026)
// Durante o rateio do desconto de nota, uma versão da consulta estourou o
// timeout e — pior — gravou em `sankhya_cache` um resultado VAZIO com
// `ok: true`. A partir daí toda chamada devolvia 0 grupos em 2 s: o cache
// "funcionava" servindo nada.
//
// Regra que fica: só gravar cache quando houver linha. Resultado vazio em
// consulta de agregação é sintoma de falha, não de "não há dado".
//
// Esta migração apaga APENAS as chaves `casafruti_arv_*`.
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    try {
      const registros = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_arv_'",
        '',
        500,
        0,
      )
      console.log('[0096] chaves de árvore encontradas: ' + (registros ? registros.length : 0))
      for (const r of registros || []) {
        try {
          app.delete(r)
          removidos++
        } catch (_) {}
      }
    } catch (err) {
      console.log('[0096] nada a limpar: ' + String(err).slice(0, 120))
    }
    console.log('[0096] removidos: ' + removidos)
  },
  (app) => {
    console.log('[0096] rollback: cache será recalculado na próxima consulta')
  },
)
