/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 9 — POR QUE `custoNaDataDaVenda` ZERA CINCO LOJAS (14/12/2026)
 * ===================================================================
 * MEDIDO (sonda 8), dez/2026, produtos com custo > 0,01:
 *   emp1 3.228/5.113 · emp3 2.552/4.635 · emp4 529/732 · emp6 532/763
 *   emp8  13/4.564 · emp9 14/5.108 · emp10 12/4.790 · emp12 19/6.155
 *   emp13 16/5.489 · emp14 578/2.255
 *
 * Cinco lojas têm DOZE a DEZENOVE produtos com custo, em milhares de vendidos.
 * A tabela `casafruti_custo` delas é saudável (65k-145k linhas, cussemicm
 * > 0 em 300/300). Então o corte é na consulta ao ERP.
 *
 * O `custoNaDataDaVenda` faz:
 *    WHERE K2.CODPROD = ITE.CODPROD
 *      AND K2.CODEMP  = CAB.CODEMP
 *      AND K2.DTATUAL <= CAB.DTNEG
 *
 * Se a loja vende mas o custo dela no ERP é de OUTRA empresa (custo
 * compartilhado/CD), o `K2.CODEMP = CAB.CODEMP` não acha nada e o NVL vira 0.
 *
 * Esta sonda mede, no BANCO local, quantos produtos de dez/2026 existem em
 * `casafruti_custo` na PRÓPRIA loja e quantos só existem em OUTRA loja.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      /* produtos vendidos nessa loja em dez/2026 */
      const vendidos = {}
      let pg = 0
      while (pg < 8) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202612' && codemp = " + emp,
            'id',
            1000,
            pg * 1000,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const x of lote) vendidos[String(x.getInt('codprod'))] = true
        if (lote.length < 1000) break
        pg++
      }

      const lista = Object.keys(vendidos)
      if (!lista.length) {
        out.push({ emp: emp, vendidos: 0 })
        continue
      }

      /* quantos desses produtos têm custo na PRÓPRIA loja (qualquer data) */
      let naPropria = 0
      let emOutra = 0
      const outroMap = {}
      /* amostra de 400 produtos para não estourar tempo */
      const amostra = lista.slice(0, 400)
      for (let i = 0; i < amostra.length; i += 40) {
        const bloco = amostra.slice(i, i + 40)
        const expr = bloco
          .map(function (c) {
            return 'codprod = ' + c
          })
          .join(' || ')
        try {
          const achou = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + emp + ' && (' + expr + ')',
            'id',
            1,
            0,
          )
          if (achou && achou.length) naPropria++
        } catch (_) {}
        try {
          const fora = app.findRecordsByFilter(
            'casafruti_custo',
            'codemp != ' + emp + ' && (' + expr + ')',
            'id',
            40,
            0,
          )
          for (const f of fora || []) {
            outroMap[String(f.getInt('codemp'))] = true
            if (f.getInt('codprod')) emOutra++
          }
        } catch (_) {}
      }

      out.push({
        emp: emp,
        vendidos: lista.length,
        amostra: amostra.length,
        blocos_com_custo_proprio: naPropria,
        linhas_em_outra_loja: emOutra,
        outras_lojas_com_esse_produto: Object.keys(outroMap).sort(),
      })
    }

    throw new Error('CUSTO_EMP::' + JSON.stringify(out))
  },
  function (app) {},
)
