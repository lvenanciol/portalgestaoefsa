// ============================================================================
// 0094 — Invalida o cache de ESTOQUE do CD RJ
//
// CONTEXTO (27/11/2026)
// A primeira versão do hook `casafruti/estoques` filtrava vendas só pelo TOP
// 1154 (regra do ERP). Na base Casafruti o CD RJ (CODEMP 11) não tem venda
// nesse TOP — o movimento dele é transferência (1150). Com isso o CD aparecia
// inteiro como "SEM GIRO", e o resultado ficou gravado em `sankhya_cache`.
//
// O hook já foi corrigido (usa 1150/1557 quando a empresa não tem 1154), mas
// o cache antigo continuaria servindo o número errado. Esta migração apaga
// apenas as chaves de estoque do CD RJ para forçar o recálculo.
//
// Só mexe em chaves `casafruti_est_11_*`. Nenhum outro dado é tocado.
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    try {
      const registros = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_est_11_'",
        '',
        200,
        0,
      )
      console.log(
        '[0094] caches de estoque do CD RJ encontrados: ' + (registros ? registros.length : 0),
      )
      for (const r of registros || []) {
        try {
          app.delete(r)
          removidos++
        } catch (_) {}
      }
    } catch (err) {
      console.log('[0094] nada a limpar: ' + String(err).slice(0, 120))
    }
    console.log('[0094] removidos: ' + removidos)
  },
  (app) => {
    // rollback: o cache é recalculável, não há o que restaurar
    console.log('[0094] rollback: caches serao recalculados na proxima consulta')
  },
)
