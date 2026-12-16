/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 30 — ler o custo de `casafruti_custo` com `findRecordsByFilter`.
 *
 * DESCOBERTA: `$app.db().newQuery(...).all()` LANÇA neste PocketBase
 * ("Invalid variable type: must be a pointer"), mesmo sem .bind(). Está
 * documentado no próprio código do projeto (casafruti_perdas_consumo.js) e era
 * o que derrubava o `mapaCusto` do CMV em silêncio.
 *
 * O caminho que funciona: `findRecordsByFilter` com ordenação `-data_ref` — o
 * primeiro registro de cada produto é o mais recente até a data. É o MESMO
 * critério de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    /* quantos itens do inventario precisamos */
    const cods = [20010679, 791, 344, 327, 11945, 20680, 20496, 202, 333]
    const orIds = cods
      .map(function (c) {
        return 'codprod=' + c
      })
      .join(' || ')
    const filtro = '(' + orIds + ') && codemp = ' + EMP + " && data_ref <= '" + DT + "'"

    let mapa = {}
    let ms = 0
    let linhas = 0
    try {
      const t = new Date().getTime()
      const rows = app.findRecordsByFilter('casafruti_custo', filtro, 'codprod, -data_ref', 500, 0)
      ms = new Date().getTime() - t
      linhas = rows ? rows.length : 0
      for (const r of rows) {
        const k = String(r.getInt('codprod'))
        /* ordenado por -data_ref: o primeiro de cada produto é o mais recente */
        if (mapa[k] === undefined) mapa[k] = Number(r.getFloat('cussemicm')) || 0
      }
      out.busca = { ok: true, ms: ms, linhas: linhas, produtos: Object.keys(mapa).length }
    } catch (e) {
      out.busca = { erro: String(e).slice(0, 120) }
    }

    /* compara com o que o inventario exibiu (sonda 17) */
    const esperado = {
      20010679: 894.839,
      344: 74.0102,
      327: 40.5457,
      791: 8.2934,
      11945: 17.3494,
      20680: 9.2832,
      20496: 100.3623,
      202: 10.6024,
      333: 42.5408,
    }
    const comp = []
    for (const c of cods) {
      const v = mapa[String(c)]
      const e = esperado[c]
      comp.push({
        cod: c,
        base: v === undefined ? null : Math.round(v * 10000) / 10000,
        inv: e,
        igual: v !== undefined && e !== undefined && Math.abs(v - e) < 0.01,
      })
    }
    out.comparacao = comp
    out.iguais = comp.filter(function (x) {
      return x.igual
    }).length
    out.total = comp.length

    throw new Error('S30::' + JSON.stringify(out))
  },
  function (app) {},
)
