/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — BOVINO e a árvore de grupos (15/12/2026)
 * ================================================
 * O print mostra BOVINO como SUBGRUPO de HORTIFRUTI, com 140 produtos,
 * R$ 648.455,12 de venda e % CMV = 0,00% — enquanto o % CMV A.A é 58,02%.
 * Carne bovina em hortifruti é estranho, e custo zero com venda alta é pior.
 *
 * Três perguntas:
 *   1) BOVINO é mesmo filho de HORTIFRUTI no Sankhya, ou a derivação errou?
 *   2) Os produtos de BOVINO têm `custo` = 0 na `produto_metricas`?
 *   3) O custo desses produtos existe em `casafruti_custo`? (se existe e não foi
 *      aplicado, é falha de carga; se não existe, é falha de origem)
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = { grupos_hortifruti: [], bovino_produtos: [], hierarquia_pais: [] }

    /* ---------- 1) o que está na tabela de grupos ---------- */
    /* todos os grupos chamados BOVINO ou HORTIFRUTI, nos dois níveis */
    for (const nome of ['BOVINO', 'HORTIFRUTI']) {
      let pg = 0
      while (pg < 5) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" + PER + "' && grupo ~ '" + nome + "'",
            'nivel,codemp',
            50,
            pg * 50,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const x of lote) {
          out.grupos_hortifruti.push({
            nome: String(x.getString('grupo')),
            nivel: String(x.getString('nivel')),
            codgrupo: x.getInt('codgrupo'),
            codgrupai: x.getInt('codgrupai'),
            codemp: x.getInt('codemp'),
            custo_mes: Math.round((Number(x.getFloat('custo_mes')) || 0) * 100) / 100,
            qtd_mes: Math.round((Number(x.getFloat('qtd_mes')) || 0) * 100) / 100,
          })
        }
        if (lote.length < 50) break
        pg++
      }
    }

    /* ---------- 2) produtos de BOVINO na origem ---------- */
    /* primeiro descubro o codgrupo de BOVINO (nivel filho) */
    const codBovino = {}
    try {
      const bs = app.findRecordsByFilter(
        'casafruti_cmv_grupo',
        "periodo = '" + PER + "' && nivel = 'filho' && grupo ~ 'BOVINO'",
        'id',
        20,
        0,
      )
      for (const b of bs || [])
        codBovino[String(b.getInt('codgrupo'))] = String(b.getString('grupo'))
    } catch (_) {}

    out.cods_bovino = codBovino

    /* agora os produtos desses códigos */
    let pgP = 0
    let nProd = 0
    let fatTot = 0
    let cusTot = 0
    let comCusto = 0
    let semCustoComVenda = 0
    const amostra = []
    const codsProdSemCusto = []
    while (pgP < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pgP * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const cg = String(x.getInt('codgrupo'))
        if (!codBovino[cg]) continue
        const f = Number(x.getFloat('fat')) || 0
        if (!(f > 0)) continue
        const c = Number(x.getFloat('custo')) || 0
        nProd++
        fatTot += f
        cusTot += c
        if (c > 0.01) comCusto++
        else {
          semCustoComVenda++
          if (codsProdSemCusto.length < 40) codsProdSemCusto.push(x.getInt('codprod'))
        }
        if (amostra.length < 8) {
          amostra.push({
            cod: x.getInt('codprod'),
            emp: x.getInt('codemp'),
            fat: Math.round(f * 100) / 100,
            qtd: Math.round((Number(x.getFloat('qtd')) || 0) * 1000) / 1000,
            custo: Math.round(c * 100) / 100,
            custo_aa: Math.round((Number(x.getFloat('custo_aa')) || 0) * 100) / 100,
            codgrupo: x.getInt('codgrupo'),
            codgrupai: x.getInt('codgrupai'),
          })
        }
      }
      if (lote.length < 1000) break
      pgP++
    }

    out.bovino = {
      produtos_com_venda: nProd,
      fat: Math.round(fatTot * 100) / 100,
      custo: Math.round(cusTot * 100) / 100,
      pct_cmv: fatTot ? Math.round((cusTot / fatTot) * 10000) / 100 : null,
      com_custo: comCusto,
      sem_custo_com_venda: semCustoComVenda,
      amostra: amostra,
      cods_sem_custo: codsProdSemCusto.slice(0, 12),
    }

    /* ---------- 3) existe custo para esses produtos em casafruti_custo? ---------- */
    let achouCusto = 0
    let testados = 0
    for (const cod of codsProdSemCusto.slice(0, 12)) {
      testados++
      try {
        const cs = app.findRecordsByFilter('casafruti_custo', 'codprod = ' + cod, '-data_ref', 1, 0)
        if (cs && cs.length) {
          achouCusto++
          if (!out.amostra_custo) out.amostra_custo = []
          out.amostra_custo.push({
            codprod: cod,
            emp: cs[0].getInt('codemp'),
            data: String(cs[0].getString('data_ref')),
            cussemicm: Math.round((Number(cs[0].getFloat('cussemicm')) || 0) * 10000) / 10000,
          })
        }
      } catch (_) {}
    }
    out.custo_em_casafruti_custo = { testados: testados, encontrados: achouCusto }

    /* ---------- 4) a árvore: quem são os grupos pai ---------- */
    try {
      const pais = app.findRecordsByFilter(
        'casafruti_cmv_grupo',
        "periodo = '" + PER + "' && nivel = 'pai' && codemp = 12",
        'codgrupo',
        60,
        0,
      )
      for (const p of pais || []) {
        out.hierarquia_pais.push({
          cod: p.getInt('codgrupo'),
          nome: String(p.getString('grupo')),
          custo: Math.round((Number(p.getFloat('custo_mes')) || 0) * 100) / 100,
        })
      }
    } catch (_) {}

    throw new Error('BOVINO::' + JSON.stringify(out))
  },
  function (app) {},
)
