/// <reference path="../pb_data/types.d.ts" />
/**
 * GRADE9 — limpa o cache do card de dez/26 para forcar o recalculo com a
 * correcao do A.A (base local). A chave e `casafruti_des10_<ano>_<mes>_todas`.
 * Só apaga a competencia corrente; nenhuma outra.
 */
migrate(
  function (app) {
    const alvos = ['casafruti_des10_2026_12_todas', 'casafruti_des10_2026_11_todas']
    const apagados = []
    for (const c of alvos) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: c })
        if (r) {
          app.delete(r)
          apagados.push(c)
        }
      } catch (_) {}
    }
    console.log('[des-cache] apagados: ' + apagados.join(', '))
  },
  function (app) {},
)
