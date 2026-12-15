/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL DO GRUPO HORTIFRUTI — 15/12/2026
 * ============================================
 * O print do dono: N1 de HORTIFRUTI = 50,57%; N2 do mesmo grupo = 15,05% com
 * "91 subgrupos"; BOVINO = 0,00% no N2 e no N3.
 *
 * Provo aqui, com o dado já recarregado e realinhado:
 *   1) quantos subgrupos HORTIFRUTI tem de verdade;
 *   2) o % CMV de HORTIFRUTI no N1 e no N2 — têm de ser o mesmo número;
 *   3) o % CMV de BOVINO (que pertence a AÇOUGUE, não a HORTIFRUTI);
 *   4) a soma dos filhos de HORTIFRUTI fecha com o pai?
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    const somar = function (colecao, campo, filtro) {
      let pg = 0
      let total = 0
      let n = 0
      while (pg < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(colecao, filtro, 'id', 500, pg * 500)
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const x of lote) {
          total += Number(x.getFloat(campo)) || 0
          n++
        }
        if (lote.length < 500) break
        pg++
      }
      return { n: n, total: Math.round(total * 100) / 100 }
    }

    /* HORTIFRUTI no N1 (nivel pai) */
    const hortiFat = somar(
      'casafruti_grupo_metricas',
      'fat_mes',
      "periodo = '" + PER + "' && nivel = 'pai' && codgrupo = 10000",
    )
    const hortiCus = somar(
      'casafruti_cmv_grupo',
      'custo_mes',
      "periodo = '" + PER + "' && nivel = 'pai' && codgrupo = 10000",
    )
    out.hortifruti_N1 = {
      fat: hortiFat.total,
      custo: hortiCus.total,
      pct: hortiFat.total ? Math.round((hortiCus.total / hortiFat.total) * 10000) / 100 : null,
    }

    /* HORTIFRUTI no N2: soma dos filhos (codgrupai = 10000) */
    let pg = 0
    let nFilhos = 0
    let fatFilhos = 0
    let cusFilhos = 0
    const nomes = {}
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = String(x.getInt('codgrupo'))
        if (!nomes[cod]) {
          nomes[cod] = { nome: String(x.getString('grupo')), fat: 0, cus: 0 }
          nFilhos++
        }
        nomes[cod].fat += Number(x.getFloat('fat_mes')) || 0
        fatFilhos += Number(x.getFloat('fat_mes')) || 0
      }
      break
    }
    pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = String(x.getInt('codgrupo'))
        const c = Number(x.getFloat('custo_mes')) || 0
        if (nomes[cod]) nomes[cod].cus += c
        cusFilhos += c
      }
      break
    }

    const listaFilhos = []
    for (const k in nomes) {
      listaFilhos.push({
        cod: Number(k),
        nome: nomes[k].nome,
        fat: Math.round(nomes[k].fat * 100) / 100,
        cus: Math.round(nomes[k].cus * 100) / 100,
        pct: nomes[k].fat ? Math.round((nomes[k].cus / nomes[k].fat) * 10000) / 100 : null,
      })
    }
    listaFilhos.sort(function (a, b) {
      return b.fat - a.fat
    })

    out.hortifruti_N2 = {
      subgrupos: nFilhos,
      fat: Math.round(fatFilhos * 100) / 100,
      custo: Math.round(cusFilhos * 100) / 100,
      pct: fatFilhos ? Math.round((cusFilhos / fatFilhos) * 10000) / 100 : null,
      filhos: listaFilhos,
    }

    /* BOVINO — pertence a AÇOUGUE (100000) */
    const bovFat = somar(
      'casafruti_grupo_metricas',
      'fat_mes',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100200",
    )
    const bovCus = somar(
      'casafruti_cmv_grupo',
      'custo_mes',
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupo = 100200",
    )
    out.bovino = {
      fat: bovFat.total,
      custo: bovCus.total,
      pct: bovFat.total ? Math.round((bovCus.total / bovFat.total) * 10000) / 100 : null,
    }

    /* quantos subgrupos o N2 devolveria SEM filtro de pai */
    const todos = somar(
      'casafruti_grupo_metricas',
      'fat_mes',
      "periodo = '" + PER + "' && nivel = 'filho'",
    )
    out.todos_subgrupos_sem_pai = todos.n

    throw new Error('HORTI::' + JSON.stringify(out))
  },
  function (app) {},
)
