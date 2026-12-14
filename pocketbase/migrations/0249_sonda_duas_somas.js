/// <reference path="../pb_data/types.d.ts" />
/**
 * AS DUAS SOMAS NA MESMA PASSAGEM — 14/12/2026
 * ============================================
 * Medições anteriores deram números incoerentes entre si:
 *   · soma direta de `custo` (N3) ...... 2.107.988,76  (21.451 linhas)
 *   · soma agrupada por codgrupai ...... 2.256.898,86  (22.667 linhas)
 *
 * A diferença de ~R$ 149 mil não pode vir do mesmo conjunto de linhas. Ou as
 * duas leituras viram estados diferentes da tabela, ou uma delas está com o
 * filtro diferente. Aqui as duas somas saem do MESMO laço, linha a linha.
 *
 * Também confiro se `codgrupai` é nulo/zero em alguma linha e quantas linhas
 * têm `custo` > 0 — para separar "custo" de "contagem de linhas".
 */
migrate(
  function (app) {
    const PER = '202612'
    let somaDireta = 0
    let somaPorPai = 0
    let linhas = 0
    let linhasFatPositivo = 0
    let linhasCustoPositivo = 0
    let linhasPaiZero = 0
    let custoPaiZero = 0
    let custoFatZero = 0
    const porEmp = {}

    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (e) {
        throw new Error('LEITURA_FALHOU::' + String(e).slice(0, 120))
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        linhas++
        const ce = String(x.getInt('codemp'))
        const fat = Number(x.getFloat('fat')) || 0
        const cus = Number(x.getFloat('custo')) || 0
        const pai = x.getInt('codgrupai')

        somaDireta += cus
        if (cus > 0.01) linhasCustoPositivo++

        if (fat > 0) {
          linhasFatPositivo++
          if (pai === null || pai === undefined || pai === 0) {
            linhasPaiZero++
            custoPaiZero += cus
          } else {
            somaPorPai += cus
          }
        } else {
          custoFatZero += cus
        }

        if (!porEmp[ce]) porEmp[ce] = { direto: 0, comPai: 0, semPai: 0 }
        porEmp[ce].direto += cus
        if (fat > 0) {
          if (pai === null || pai === undefined || pai === 0) porEmp[ce].semPai += cus
          else porEmp[ce].comPai += cus
        }
      }
      if (lote.length < 1000) break
      pg++
    }

    throw new Error(
      'DUAS_SOMAS::' +
        JSON.stringify({
          linhas_total: linhas,
          linhas_fat_positivo: linhasFatPositivo,
          linhas_custo_positivo: linhasCustoPositivo,
          soma_direta_todas: Math.round(somaDireta * 100) / 100,
          soma_por_pai_fat_positivo: Math.round(somaPorPai * 100) / 100,
          linhas_sem_pai: linhasPaiZero,
          custo_sem_pai: Math.round(custoPaiZero * 100) / 100,
          custo_loja_fat_zero: Math.round(custoFatZero * 100) / 100,
          conferencia:
            Math.round((somaPorPai + custoPaiZero + custoFatZero - somaDireta) * 100) / 100,
          por_empresa: porEmp,
        }),
    )
  },
  function (app) {},
)
