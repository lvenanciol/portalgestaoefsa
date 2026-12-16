/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 29 — validar a leitura do custo a partir de `casafruti_custo` (item a).
 * `casafruti_custo` vive no PocketBase (SQLite); os itens do inventario vem do
 * Oracle. Nao ha JOIN possivel entre os dois: o custo e buscado aqui e juntado
 * em JS. Preciso de uma query eficiente (o self-join custava 13 s).
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    let mapa = {}
    let ms = 0
    try {
      const t = new Date().getTime()
      const sql =
        'SELECT codprod, cussemicm, MAX(data_ref) AS d FROM casafruti_custo ' +
        'WHERE codemp = ' +
        EMP +
        " AND data_ref <= '" +
        DT +
        "' GROUP BY codprod"
      const rows = app.db().newQuery(sql).all()
      ms = new Date().getTime() - t
      for (const r of rows) {
        mapa[String(r.getInt('codprod'))] = Number(r.getFloat('cussemicm')) || 0
      }
      out.query = { ok: true, ms: ms, produtos: Object.keys(mapa).length }
    } catch (e) {
      out.query = { erro: String(e).slice(0, 120) }
    }

    const amostra = [
      { cod: 20010679, n: 'GP COMBO 12 LINH', esperado: 894.839 },
      { cod: 791, n: 'PAO FRANCES KG M', esperado: 8.2934 },
      { cod: 344, n: 'FILE MIGNON SEM', esperado: 74.0102 },
    ]
    out.amostra = amostra.map(function (x) {
      const v = mapa[String(x.cod)]
      return {
        cod: x.cod,
        n: x.n,
        da_base: v === undefined ? null : Math.round(v * 10000) / 10000,
        inventario: x.esperado,
        igual: v !== undefined && Math.abs(v - x.esperado) < 0.01,
      }
    })
    out.produtos_na_base = Object.keys(mapa).length

    throw new Error('S29::' + JSON.stringify(out))
  },
  function (app) {},
)
