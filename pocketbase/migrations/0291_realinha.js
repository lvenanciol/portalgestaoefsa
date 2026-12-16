/// <reference path="../pb_data/types.d.ts" />
/**
 * REALINHAMENTO DAS DERIVADAS — item (a3), 16/12/2026
 * ====================================================
 * O DONO autorizou. O N1 de AVES mostrava fat R$ 18.704,02 enquanto o produto
 * soma R$ 198.927,12 — a derivada `grupo_metricas` não foi realinhada depois
 * da última recarga de produto.
 *
 * Este é o mesmo trabalho do cron `casafruti_cmv_realinhar`, rodado agora para
 * o período 202612. Regrava `grupo_metricas` e `cmv_grupo` somando
 * `produto_metricas` — nada é inventado, tudo vem da base.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = { periodo: PER, gravados_grupo: 0, gravados_cmv: 0, apagados: 0 }

    /* 1) ler produto_metricas e agregar por (codemp, codgrupo) e (codemp, codgrupai) */
    const porFilho = {}
    const porPai = {}
    const nomes = {}
    let pg = 0
    let lidos = 0
    while (pg < 80) {
      const lote = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + PER + "'",
        '',
        1000,
        pg * 1000,
      )
      if (!lote || !lote.length) break
      for (const r of lote) {
        lidos++
        const emp = r.getInt('codemp')
        const cf = r.getInt('codgrupo')
        const cp = r.getInt('codgrupai')
        const nome = String(r.getString('produto') || '')
        if (cf) {
          const k = emp + '|' + cf
          if (!porFilho[k])
            porFilho[k] = { emp: emp, cod: cf, pai: cp, fat: 0, cus: 0, qtd: 0, n: 0 }
          porFilho[k].fat += Number(r.getFloat('fat')) || 0
          porFilho[k].cus += Number(r.getFloat('custo')) || 0
          porFilho[k].qtd += Number(r.getFloat('qtd')) || 0
          porFilho[k].n++
        }
        if (cp) {
          const k2 = emp + '|' + cp
          if (!porPai[k2]) porPai[k2] = { emp: emp, cod: cp, fat: 0, cus: 0, qtd: 0, n: 0 }
          porPai[k2].fat += Number(r.getFloat('fat')) || 0
          porPai[k2].cus += Number(r.getFloat('custo')) || 0
          porPai[k2].qtd += Number(r.getFloat('qtd')) || 0
          porPai[k2].n++
        }
        if (nome.length > 2) out.amostraProduto = nome
      }
      if (lote.length < 1000) break
      pg++
    }
    out.lidos = lidos
    out.grupos_filho = Object.keys(porFilho).length
    out.grupos_pai = Object.keys(porPai).length

    /* 2) nomes dos grupos: do cadastro local (grupo_metricas já os tem) */
    try {
      let pgN = 0
      while (pgN < 6) {
        const l = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "'",
          '',
          1000,
          pgN * 1000,
        )
        if (!l || !l.length) break
        for (const r of l) {
          const c = r.getInt('codgrupo')
          const g = String(r.getString('grupo') || '')
          if (!nomes[c] && g) nomes[c] = g
        }
        if (l.length < 1000) break
        pgN++
      }
    } catch (_) {}
    out.nomes = Object.keys(nomes).length

    /* 3) gravar grupo_metricas (fat/qtd) por (periodo, codemp, nivel, codgrupo) */
    const gravaGrupo = function (app, mapa, nivel) {
      let ok = 0
      const chaves = Object.keys(mapa)
      for (const k of chaves) {
        const x = mapa[k]
        try {
          const filtro =
            "periodo = '" +
            PER +
            "' && codemp = " +
            x.emp +
            " && nivel = '" +
            nivel +
            "' && codgrupo = " +
            x.cod
          let rec = null
          try {
            const achou = app.findRecordsByFilter('casafruti_grupo_metricas', filtro, '', 1, 0)
            if (achou && achou.length) rec = achou[0]
          } catch (_) {}
          if (!rec) {
            const col = app.findCollectionByNameOrId('casafruti_grupo_metricas')
            rec = new Record(col)
            rec.set('periodo', PER)
            rec.set('codemp', x.emp)
            rec.set('nivel', nivel)
            rec.set('codgrupo', x.cod)
            rec.set('codgrupai', x.pai || null)
          }
          rec.set('grupo', nomes[x.cod] || x.cod)
          rec.set('fat_mes', Math.round(x.fat * 100) / 100)
          rec.set('qtd_mes', Math.round(x.qtd * 1000) / 1000)
          app.save(rec)
          ok++
        } catch (_) {}
      }
      return ok
    }

    const gravaCmv = function (app, mapa, nivel) {
      let ok = 0
      for (const k of Object.keys(mapa)) {
        const x = mapa[k]
        try {
          const filtro =
            "periodo = '" +
            PER +
            "' && codemp = " +
            x.emp +
            " && nivel = '" +
            nivel +
            "' && codgrupo = " +
            x.cod
          let rec = null
          try {
            const achou = app.findRecordsByFilter('casafruti_cmv_grupo', filtro, '', 1, 0)
            if (achou && achou.length) rec = achou[0]
          } catch (_) {}
          if (!rec) {
            const col = app.findCollectionByNameOrId('casafruti_cmv_grupo')
            rec = new Record(col)
            rec.set('periodo', PER)
            rec.set('codemp', x.emp)
            rec.set('nivel', nivel)
            rec.set('codgrupo', x.cod)
            rec.set('codgrupai', x.pai || null)
          }
          rec.set('custo_mes', Math.round(x.cus * 100) / 100)
          rec.set('qtd_mes', Math.round(x.qtd * 1000) / 1000)
          rec.set('produtos', x.n)
          app.save(rec)
          ok++
        } catch (_) {}
      }
      return ok
    }

    out.gravados_grupo = gravaGrupo(app, porFilho, 'filho') + gravaGrupo(app, porPai, 'pai')
    out.gravados_cmv = gravaCmv(app, porFilho, 'filho') + gravaCmv(app, porPai, 'pai')

    throw new Error('REAL::' + JSON.stringify(out))
  },
  function (app) {},
)
