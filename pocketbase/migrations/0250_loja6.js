/// <reference path="../pb_data/types.d.ts" />
/**
 * O QUE SOBRA NA LOJA 6 — 14/12/2026
 * ==================================
 * Depois de remover os fantasmas, o resíduo caiu de R$ 658,30 para R$ 636,09
 * e está TODO na loja 6. A loja 4 zerou.
 *
 * Se ainda há diferença na loja 6 depois da limpeza, o registro dela TEM
 * produto na origem (senão teria sido apagado) — mas o valor gravado não
 * corresponde à soma dos produtos. Hipótese: existe um grupo FILHO gravado
 * cujo `codgrupai` na origem é outro, e o realinhamento o contou em dois
 * lugares; ou sobrou um registro de grupo com `nivel` trocado.
 *
 * Esta sonda lista, loja 6, todos os registros de cmv_grupo com o valor
 * gravado e o valor que os produtos daquele grupo somam.
 */
migrate(
  function (app) {
    const PER = '202612'
    const LOJA = 6

    /* soma dos produtos por grupo pai e por grupo filho, na loja 6 */
    const porPai = {}
    const porFilho = {}
    let totalProd = 0
    let pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "' && codemp = " + LOJA,
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const c = Number(x.getFloat('custo')) || 0
        totalProd += c
        const gp = String(x.getInt('codgrupai'))
        const gf = String(x.getInt('codgrupo'))
        porPai[gp] = (porPai[gp] || 0) + c
        porFilho[gf] = (porFilho[gf] || 0) + c
      }
      if (lote.length < 1000) break
      pg++
    }

    /* o que está gravado na loja 6 */
    const gravados = []
    let pg2 = 0
    while (pg2 < 10) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && codemp = " + LOJA,
          'id',
          500,
          pg2 * 500,
        )
      } catch (_) {
        break
      }
      if (!lote2 || !lote2.length) break
      for (const y of lote2) {
        const niv = String(y.getString('nivel'))
        const cod = String(y.getInt('codgrupo'))
        const grav = Math.round((Number(y.getFloat('custo_mes')) || 0) * 100) / 100
        const orig = Math.round(((niv === 'pai' ? porPai[cod] : porFilho[cod]) || 0) * 100) / 100
        gravados.push({
          nivel: niv,
          grupo: cod,
          gravado: grav,
          origem: orig,
          dif: Math.round((grav - orig) * 100) / 100,
        })
      }
      if (lote2.length < 500) break
      pg2++
    }

    const comDif = gravados.filter(function (g) {
      return Math.abs(g.dif) > 0.005
    })

    throw new Error(
      'LOJA6::' +
        JSON.stringify({
          total_produtos: Math.round(totalProd * 100) / 100,
          registros: gravados.length,
          com_diferenca: comDif.length,
          detalhe: comDif,
        }),
    )
  },
  function (app) {},
)
