/// <reference path="../pb_data/types.d.ts" />
/**
 * MEDIÇÃO — O QUE O N1 VÊ DEPOIS DA MINHA MUDANÇA (14/12/2026)
 * ============================================================
 * Compara, no BANCO (sem HTTP):
 *   a) soma de `custo` de produto_metricas por grupo PAI
 *   b) soma de `custo` de produto_metricas por grupo FILHO
 *   c) o que está gravado em cmv_grupo (pai e filho)
 * Se (a) e (b) dão o mesmo total e (c) difere, o problema é só a ordem de
 * escrita dentro do hook. Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const out = {}

    function somaProd(campo) {
      const acc = {}
      let pg = 0
      let total = 0
      while (pg < 60) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612'",
          'id',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const x of lote) {
          /* descarta loja sem faturamento no mês, igual ao card */
          if (!(Number(x.getFloat('fat')) > 0)) continue
          const k = String(x.getInt(campo))
          acc[k] = (acc[k] || 0) + (Number(x.getFloat('custo')) || 0)
          total += Number(x.getFloat('custo')) || 0
        }
        if (lote.length < 1000) break
        pg++
      }
      return { acc: acc, total: total, grupos: Object.keys(acc).length }
    }

    try {
      const pai = somaProd('codgrupai')
      out.prod_pai = {
        grupos: pai.grupos,
        custo: Math.round(pai.total * 100) / 100,
      }
    } catch (e) {
      out.prod_pai = { erro: String(e).slice(0, 80) }
    }

    try {
      const filho = somaProd('codgrupo')
      out.prod_filho = {
        grupos: filho.grupos,
        custo: Math.round(filho.total * 100) / 100,
      }
    } catch (e) {
      out.prod_filho = { erro: String(e).slice(0, 80) }
    }

    for (const niv of ['pai', 'filho']) {
      try {
        let soma = 0
        let n = 0
        let pg = 0
        while (pg < 40) {
          const lote = app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            "periodo = '202612'",
            'id',
            1000,
            pg * 1000,
          )
          if (!lote || !lote.length) break
          for (const x of lote) {
            if (String(x.getString('nivel')) !== niv) continue
            soma += Number(x.getFloat('custo_mes')) || 0
            n++
          }
          if (lote.length < 1000) break
          pg++
        }
        out['cmv_grupo_' + niv] = { n: n, custo: Math.round(soma * 100) / 100 }
      } catch (e) {
        out['cmv_grupo_' + niv] = { erro: String(e).slice(0, 80) }
      }
    }

    throw new Error('MED::' + JSON.stringify(out))
  },
  function (app) {},
)
