/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — quantos subgrupos o nível 2 REALMENTE devolve? (15/12/2026)
 * ==================================================================
 * O print do N2 de HORTIFRUTI diz "91 subgrupos" no topo e "Total (101
 * subgrupos)" no rodapé — dois números diferentes na MESMA tela.
 *
 * E o ERP tem só 6 filhos diretos de HORTIFRUTI (10000): FRUTAS, LEGUMES,
 * VERDURAS, TEMPEROS, OVOS, EXÓTICOS. Os 91 do print são todos os subgrupos
 * do período, sem filtro de pai — exatamente o defeito que a correção de
 * 30/11/2026 dizia ter resolvido.
 *
 * Reproduzo aqui o filtro que a rota monta, passo a passo, para achar onde
 * ele se perde:
 *   1) `periodo && nivel` → quantos?
 *   2) `+ codgrupai = 10000` → quantos?
 *   3) `+ codemp = 12` → quantos?
 *   4) a combinação que a rota usa (1 loja) → quantos?
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = {}

    const conta = function (f, t) {
      try {
        let pg = 0
        let n = 0
        while (pg < 10) {
          const l = app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            f,
            'codgrupo',
            500,
            pg * 500,
          )
          if (!l || !l.length) break
          n += l.length
          if (l.length < 500) break
          pg++
        }
        return n
      } catch (e) {
        return { erro: String(e).slice(0, 90) }
      }
    }

    /* 1) base */
    out.sem_filtro_pai = conta("periodo = '" + PER + "' && nivel = 'filho'")

    /* 2) com pai */
    out.com_pai_10000 = conta("periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000")

    /* 3) pai + loja 12 */
    out.pai_mais_loja12 = conta(
      "periodo = '" + PER + "' && nivel = 'filho' && codgrupai = 10000 && codemp = 12",
    )

    /* 4) sem pai, com loja 12 (o que a tela mostraria se o filtro sumisse) */
    out.sem_pai_loja12 = conta("periodo = '" + PER + "' && nivel = 'filho' && codemp = 12")

    /* 5) quantos filhos distintos existem para CADA pai */
    const porPai = {}
    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'filho'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cp = String(x.getInt('codgrupai'))
        if (!porPai[cp]) porPai[cp] = { registros: 0, nomes: {} }
        porPai[cp].registros++
        porPai[cp].nomes[String(x.getString('grupo'))] = 1
      }
      break
    }
    const resumoPai = []
    for (const cp in porPai) {
      resumoPai.push({
        pai: cp,
        registros: porPai[cp].registros,
        nomes_distintos: Object.keys(porPai[cp].nomes).length,
      })
    }
    out.por_pai = resumoPai

    /* 6) os filhos reais de HORTIFRUTI, por nome */
    const filhosHorti = {}
    pg = 0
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
        const nm = String(x.getString('grupo'))
        filhosHorti[nm] = (filhosHorti[nm] || 0) + 1
      }
      break
    }
    out.filhos_de_hortifruti = filhosHorti

    throw new Error('N2::' + JSON.stringify(out))
  },
  function (app) {},
)
