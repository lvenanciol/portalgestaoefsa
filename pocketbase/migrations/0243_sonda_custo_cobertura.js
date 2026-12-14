/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 2 — COBERTURA COMPLETA DE `casafruti_custo` (14/12/2026)
 * ==============================================================
 * A sonda anterior parou no limite de 120 páginas e já mostrou o essencial:
 * só as empresas 1 e 3 tinham registros. Agora: total real, por empresa e por
 * ano, para saber o tamanho do buraco.
 *
 * Lê só `codemp` e `data_ref` (campos leves) e agrega por ano.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const acc = {}
    let total = 0
    let pg = 0
    let paginas = 0

    while (pg < 400) {
      const lote = app.findRecordsByFilter('casafruti_custo', '', 'codemp', 2000, pg * 2000)
      if (!lote || !lote.length) break
      paginas++
      for (const x of lote) {
        const ce = String(x.getInt('codemp'))
        const d = String(x.getString('data_ref') || '')
        const ano = d.slice(0, 4)
        if (!acc[ce]) acc[ce] = { n: 0, min: '9999', max: '0000', anos: {} }
        acc[ce].n++
        if (d && d < acc[ce].min) acc[ce].min = d
        if (d && d > acc[ce].max) acc[ce].max = d
        acc[ce].anos[ano] = (acc[ce].anos[ano] || 0) + 1
        total++
      }
      if (lote.length < 2000) break
      pg++
    }

    const resumo = []
    const chaves = Object.keys(acc).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      const z = acc[k]
      resumo.push({ emp: Number(k), n: z.n, min: z.min, max: z.max, anos: z.anos })
    }

    throw new Error(
      'CUSTO2::' +
        JSON.stringify({
          paginas: paginas,
          total: total,
          empresas_com_custo: resumo.length,
          por_empresa: resumo,
        }),
    )
  },
  function (app) {},
)
