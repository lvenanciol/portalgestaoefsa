/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 3 — CONTAGEM EXATA DE `casafruti_custo` POR EMPRESA (14/12/2026)
 * ======================================================================
 * A sonda anterior parou no teto de 400 páginas (800 mil linhas) e por isso
 * NÃO provou ausência de ninguém — só provou o que veio antes do corte.
 * Aqui a contagem é por empresa, com filtro no índice, sem varredura cega.
 *
 * Também mede, por empresa, a MAIOR data_ref VÁLIDA (<= hoje). É isso que
 * decide se o custo de dezembro existe: a tela busca o custo na data da
 * venda, então uma tabela que para em outubro devolve custo zero em dezembro.
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const hoje = '2026-12-14'
    const out = []

    for (const emp of EMPRESAS) {
      let total = 0
      try {
        total = $app.countRecords('casafruti_custo', { filter: 'codemp = ' + emp })
      } catch (_) {
        /* versão sem countRecords: conta por páginas */
        let pg = 0
        while (pg < 200) {
          let lote = []
          try {
            lote = app.findRecordsByFilter(
              'casafruti_custo',
              'codemp = ' + emp,
              'id',
              1000,
              pg * 1000,
            )
          } catch (_) {
            break
          }
          if (!lote || !lote.length) break
          total += lote.length
          if (lote.length < 1000) break
          pg++
        }
      }

      /* maior data válida <= hoje, e quantas linhas de dezembro/2026 */
      let maxValida = ''
      let dez = 0
      let pg2 = 0
      while (pg2 < 300) {
        let lote2 = []
        try {
          lote2 = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp + " && data_ref <= '" + hoje + "'",
            '-data_ref',
            500,
            pg2 * 500,
          )
        } catch (_) {
          break
        }
        if (!lote2 || !lote2.length) break
        for (const x of lote2) {
          const d = String(x.getString('data_ref') || '')
          if (d > maxValida) maxValida = d
          if (d.slice(0, 7) === '2026-12') dez++
        }
        if (lote2.length < 500) break
        pg2++
      }

      out.push({ emp: emp, linhas: total, max_data_valida: maxValida, linhas_dez: dez })
    }

    throw new Error('CUSTO3::' + JSON.stringify(out))
  },
  function (app) {},
)
