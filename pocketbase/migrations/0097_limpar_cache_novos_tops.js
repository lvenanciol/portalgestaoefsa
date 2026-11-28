// ============================================================================
// 0097 — Limpa cache de desempenho e árvore (mudança de regra de TOPs)
//
// CONTEXTO (27/11/2026)
// As SQLs oficiais do ERP usam `CODTIPOPER IN (1101, 1154, 1156)`; eu usava
// só 1154. Com isso o faturamento de 11/2026 era R$ 15.970.884,90 em vez de
// R$ 16.058.080,13 (57 notas de diferença).
//
// Como o cache de `sankhya_cache` guarda o resultado já calculado, ele
// continuaria servindo o número antigo — o dono veria a correção como "não
// aplicada". Esta migração apaga as chaves `casafruti_des_*` e
// `casafruti_arv_*` para forçar o recálculo com a regra certa.
//
// Não toca em nenhum outro dado.
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    const padroes = ['casafruti_des_', 'casafruti_arv_', 'casafruti_gp_']
    for (const p of padroes) {
      try {
        const registros = app.findRecordsByFilter(
          'sankhya_cache',
          "chave ~ '" + p + "'",
          '',
          500,
          0,
        )
        console.log('[0097] ' + p + ': ' + (registros ? registros.length : 0))
        for (const r of registros || []) {
          try {
            app.delete(r)
            removidos++
          } catch (_) {}
        }
      } catch (err) {
        console.log('[0097] ' + p + ' nada a limpar')
      }
    }
    console.log('[0097] removidos: ' + removidos)
  },
  (app) => {
    console.log('[0097] rollback: cache será recalculado na próxima consulta')
  },
)
