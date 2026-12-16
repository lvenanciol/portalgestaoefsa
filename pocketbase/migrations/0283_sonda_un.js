/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 9 — BOVINO: o unitário é recalculado por LINHA (loja) ou pelo total?
 * ==========================================================================
 * Hipótese: a rota soma `custo/qtd` de CADA linha (loja) e multiplica pela
 * quantidade da linha. Se uma loja tem custo unitário diferente da outra, a
 * soma ponderada difere da soma direta do `custo` gravado.
 * Verifico com o FILE MIGNON (cod 239), que deu 1112,04 de diferença.
 */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'
    const alvo = 239

    try {
      const l = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + PER + "' && codprod = " + alvo,
        'codemp',
        50,
        0,
      )
      out.linhas = l.map(function (r) {
        const q = Number(r.getFloat('qtd')) || 0
        const c = Number(r.getFloat('custo')) || 0
        return {
          emp: r.getInt('codemp'),
          qtd: Math.round(q * 1000) / 1000,
          cus: Math.round(c * 100) / 100,
          un: q > 0 ? Math.round((c / q) * 10000) / 10000 : null,
        }
      })
      let qT = 0
      let cT = 0
      let somaUnXQ = 0
      for (const x of out.linhas) {
        qT += x.qtd
        cT += x.cus
        somaUnXQ += (x.un || 0) * x.qtd
      }
      out.total = {
        qtd: Math.round(qT * 1000) / 1000,
        cus: Math.round(cT * 100) / 100,
        un_medio: qT ? Math.round((cT / qT) * 10000) / 10000 : null,
        soma_un_x_qtd: Math.round(somaUnXQ * 100) / 100,
        dif: Math.round((somaUnXQ - cT) * 100) / 100,
      }
    } catch (e) {
      out.linhas = 'erro ' + String(e).slice(0, 70)
    }

    throw new Error('SONDA9::' + JSON.stringify(out))
  },
  function (app) {},
)
