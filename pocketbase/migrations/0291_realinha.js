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
 *
 * NÃO termina com `throw`: migration que grava e lança erro sofre ROLLBACK e
 * desfaz o que acabou de ser salvo. O resultado vai para `sankhya_cache`.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = { periodo: PER, gravados_grupo: 0, gravados_cmv: 0 }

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
        const fat = Number(r.getFloat('fat')) || 0
        const cus = Number(r.getFloat('custo')) || 0
        const qtd = Number(r.getFloat('qtd')) || 0
        if (cf) {
          const k = emp + '|' + cf
          if (!porFilho[k])
            porFilho[k] = { emp: emp, cod: cf, pai: cp, fat: 0, cus: 0, qtd: 0, n: 0 }
          porFilho[k].fat += fat
          porFilho[k].cus += cus
          porFilho[k].qtd += qtd
          porFilho[k].n++
        }
        if (cp) {
          const k2 = emp + '|' + cp
          if (!porPai[k2]) porPai[k2] = { emp: emp, cod: cp, fat: 0, cus: 0, qtd: 0, n: 0 }
          porPai[k2].fat += fat
          porPai[k2].cus += cus
          porPai[k2].qtd += qtd
          porPai[k2].n++
        }
      }
      if (lote.length < 1000) break
      pg++
    }
    out.lidos = lidos
    out.grupos_filho = Object.keys(porFilho).length
    out.grupos_pai = Object.keys(porPai).length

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

    const gravaGrupo = function (mapa, nivel) {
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
          rec.set('grupo', nomes[x.cod] || String(x.cod))
          rec.set('fat_mes', Math.round(x.fat * 100) / 100)
          rec.set('qtd_mes', Math.round(x.qtd * 1000) / 1000)
          app.save(rec)
          ok++
        } catch (_) {}
      }
      return ok
    }

    const gravaCmv = function (mapa, nivel) {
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

    out.gravados_grupo = gravaGrupo(porFilho, 'filho') + gravaGrupo(porPai, 'pai')
    out.gravados_cmv = gravaCmv(porFilho, 'filho') + gravaCmv(porPai, 'pai')

    /* total conferido contra a base, para provar o efeito */
    let somaFat = 0
    let somaCus = 0
    for (const k in porPai) {
      somaFat += porPai[k].fat
      somaCus += porPai[k].cus
    }
    out.n1_fat = Math.round(somaFat * 100) / 100
    out.n1_cus = Math.round(somaCus * 100) / 100
    out.n1_cmv = somaFat ? Math.round((somaCus / somaFat) * 10000) / 100 : null

    try {
      const col = app.findCollectionByNameOrId('sankhya_cache')
      const chave = 'realinha_202612_resultado'
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', chave)
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new DateTime().string())
      rec.set('status', 'ok')
      app.save(rec)
    } catch (_) {}
  },
  function (app) {},
)
