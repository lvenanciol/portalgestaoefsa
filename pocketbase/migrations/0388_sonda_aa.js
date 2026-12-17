/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA GRADE9 — SO LEITURA, NAO ALTERA NADA.
 *
 * O dono relatou que, em dez/26, a coluna "R$ A.A" da grade de lojas esta com
 * valores INCORRETOS. Eu corrigi essa coluna ontem (v0.0.2501) preenchendo o
 * mapa com `casafruti_grupo_metricas.fat_aa` "apenas onde o ERP nao trouxe".
 *
 * SUSPEITA: eu gravei o `fat_aa` de UMA linha (um grupo) em vez de SOMAR todos
 * os grupos daquela loja. `grupo_metricas` tem uma linha por (periodo, codemp,
 * nivel, codgrupo), entao cada loja tem dezenas de linhas.
 *
 * Esta sonda mede:
 *   · quantas linhas por loja e por nivel
 *   · soma de fat_aa por loja em cada nivel
 *   · soma de fat_mes por loja em cada nivel (para comparar com o ERP)
 *   · o que aconteceria se eu pegasse so a PRIMEIRA linha
 */
migrate(
  function (app) {
    const per = '202612'
    const out = { periodo: per, niveis: {}, porNivel: {}, amostra: [] }

    for (const niv of ['pai', 'filho']) {
      const acc = {}
      let linhas = 0
      try {
        let pg = 0
        while (pg < 10) {
          const lote = app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + per + "' && nivel = '" + niv + "'",
            'codemp',
            600,
            pg * 600,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const ce = r.getInt('codemp')
            if (!acc[ce]) acc[ce] = { n: 0, aa: 0, mes: 0, primeira: -1 }
            const aa = r.getFloat('fat_aa') || 0
            acc[ce].n++
            acc[ce].aa += aa
            acc[ce].mes += r.getFloat('fat_mes') || 0
            // valor da PRIMEIRA linha daquela loja (o que eu acabei gravando)
            if (acc[ce].primeira < 0) acc[ce].primeira = aa
            linhas++
          }
          if (lote.length < 600) break
          pg++
        }
      } catch (e) {
        out['erro_' + niv] = String(e).slice(0, 90)
      }
      out.niveis[niv] = linhas
      const resumo = {}
      for (const k of Object.keys(acc)) {
        resumo[k] = {
          linhas: acc[k].n,
          soma_aa: Math.round(acc[k].aa * 100) / 100,
          soma_mes: Math.round(acc[k].mes * 100) / 100,
          primeira_linha_aa: Math.round(acc[k].primeira * 100) / 100,
        }
      }
      out.porNivel[niv] = resumo
    }

    /* o que a BASE tem de fat_aa total, sem separar nivel */
    let totAA = 0
    let totMes = 0
    let nreg = 0
    try {
      let pg2 = 0
      while (pg2 < 10) {
        const lote2 = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "'",
          'codemp',
          600,
          pg2 * 600,
        )
        if (!lote2 || !lote2.length) break
        for (const r of lote2) {
          totAA += r.getFloat('fat_aa') || 0
          totMes += r.getFloat('fat_mes') || 0
          nreg++
        }
        if (lote2.length < 600) break
        pg2++
      }
    } catch (_) {}
    out.total_geral = {
      registros: nreg,
      soma_fat_aa: Math.round(totAA * 100) / 100,
      soma_fat_mes: Math.round(totMes * 100) / 100,
    }

    throw new Error('AA::' + JSON.stringify(out))
  },
  function (app) {},
)
