/// <reference path="../pb_data/types.d.ts" />
/**
 * O NEGATIVO DO TIPO 'atual' — de onde vem?
 * O card, com tipo 'atual', le o cache `casafruti_estoque_atual_v1`.
 * O resumo grava em `casafruti_estoque_resumo` com tipo 'atual'.
 * Compara os dois por loja.
 */
migrate(
  function (app) {
    const out = { cache: {}, resumo: {}, amostraNeg: [] }
    try {
      const rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_estoque_atual_v1',
      })
      const p = JSON.parse(String(rec.getString('payload') || '{}'))
      const mapa = p.mapa || {}
      for (const k of Object.keys(mapa)) {
        out.cache[k] = Math.round((Number(mapa[k]) || 0) * 100) / 100
      }
      out.cache_total = p.total
    } catch (e) {
      out.cache = 'ausente: ' + String(e).slice(0, 50)
    }
    for (const emp of [8, 9]) {
      try {
        const b = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '202612' && codemp = " + emp + " && tipo_estoque = 'atual'",
        )
        out.resumo[emp] = Math.round((Number(b.getFloat('valor')) || 0) * 100) / 100
      } catch (_) {
        out.resumo[emp] = null
      }
    }
    throw new Error('N::' + JSON.stringify(out))
  },
  function (app) {},
)
