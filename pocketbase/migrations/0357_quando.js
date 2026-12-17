/// <reference path="../pb_data/types.d.ts" />
/**
 * O NEGATIVO E MEU OU E ANTERIOR?
 * Le `updated` (default do PocketBase) dos registros de resumo tipo 'atual'.
 * Se for de antes de hoje 09:00 UTC, nao fui eu.
 * Tambem conta linhas de periodo com tipo 'atual'.
 */
migrate(
  function (app) {
    const out = { resumo_atual: {}, periodo_atual: {}, agora: new Date().toISOString() }
    for (const emp of [8, 9, 1]) {
      try {
        const b = app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          "periodo = '202612' && codemp = " + emp + " && tipo_estoque = 'atual'",
        )
        out.resumo_atual[emp] = {
          v: Math.round((Number(b.getFloat('valor')) || 0) * 100) / 100,
          upd: String(b.getString('updated') || ''),
          criado: String(b.getString('created') || ''),
        }
      } catch (_) {
        out.resumo_atual[emp] = null
      }
    }
    /* existe linha de periodo com tipo atual? */
    try {
      out.periodo_atual.n = app.countRecords('casafruti_estoque_periodo', "tipo_estoque = 'atual'")
    } catch (e) {
      out.periodo_atual = 'erro ' + String(e).slice(0, 40)
    }
    throw new Error('U::' + JSON.stringify(out))
  },
  function (app) {},
)
