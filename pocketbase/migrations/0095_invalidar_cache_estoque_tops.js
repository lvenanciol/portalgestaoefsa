// ============================================================================
// 0095 — Invalida o cache de ESTOQUE (todas as lojas)
//
// CONTEXTO (27/11/2026)
// Duas correções mudaram o cálculo depois que alguns detalhes já estavam em
// cache:
//   · TOP de venda/CD: passou a incluir 1150/1557/1109 para o CD (que não
//     vende por cupom, transfere e consome).
//   · Cobertura: deixou de ter o caso especial de 999 e passou a CORTAR
//     sempre pelo número digitado.
//
// Cache velho serviria o número antigo e o dono veria a correção "não
// aplicada". Esta migração apaga as chaves de estoque da Casafruti para
// forçar o recálculo. Nada além disso é tocado.
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    try {
      const registros = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_est_'",
        '',
        500,
        0,
      )
      console.log('[0095] caches de estoque encontrados: ' + (registros ? registros.length : 0))
      for (const r of registros || []) {
        try {
          app.delete(r)
          removidos++
        } catch (_) {}
      }
    } catch (err) {
      console.log('[0095] nada a limpar: ' + String(err).slice(0, 120))
    }
    console.log('[0095] removidos: ' + removidos)
  },
  (app) => {
    console.log('[0095] rollback: caches serao recalculados na proxima consulta')
  },
)
