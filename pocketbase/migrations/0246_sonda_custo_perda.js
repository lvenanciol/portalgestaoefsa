/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 8 — O CUSTO SE PERDE NA CONSULTA AO ERP, NÃO NA TABELA (14/12/2026)
 * =========================================================================
 * FATOS JÁ PROVADOS:
 *   · `casafruti_custo` está saudável em TODAS as 11 lojas — 65k a 145k
 *     linhas, `cussemicm` > 0 em 300/300 amostras, média R$ 9-14 (sondas 6,7).
 *   · o mapa de custo da carga lê até 200 mil linhas por empresa, acima da
 *     maior loja (145.455) — não é corte de paginação.
 *
 * E, apesar disso, cinco lojas gravam 99,7% dos produtos de dez/2026 com
 * custo ≤ 0,01 (sonda 4).
 *
 * A peça que sobra é a consulta `custoNaDataDaVenda`, que roda NO ERP:
 *     SUM(QTDNEG * NVL((SELECT MAX(K2.CUSSEMICM) KEEP (DENSE_RANK LAST
 *                       ORDER BY K2.DTATUAL) FROM TGFCUS K2
 *                       WHERE K2.CODPROD = ITE.CODPROD
 *                         AND K2.CODEMP = CAB.CODEMP
 *                         AND K2.DTATUAL <= CAB.DTNEG), 0))
 *
 * Se ela devolver menos produtos do que vendeu (ou valores ~0), o `porDia`
 * substitui o `mapaCP` bom por um custo zero — a linha `if (porDia) { usa
 * porDia }` troca a fonte confiável pela consulta do ERP sem conferir.
 *
 * Esta sonda mede, no BANCO, quantos produtos de dez/2026 têm custo > 0,01
 * por empresa, e compara com o número de produtos vendidos. É a régua para
 * saber quantos ficaram de fora.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let pg = 0
      let vendidos = 0
      let comCusto = 0
      let somaFat = 0
      let somaCusto = 0
      let somaQtd = 0
      let qtdSemCusto = 0

      while (pg < 10) {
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
        for (const x of lote) {
          vendidos++
          const c = Number(x.getFloat('custo')) || 0
          const q = Number(x.getFloat('qtd')) || 0
          somaFat += Number(x.getFloat('fat')) || 0
          somaQtd += q
          if (c > 0.01) comCusto++
          else qtdSemCusto += q
          somaCusto += c
        }
        if (lote.length < 1000) break
        pg++
      }

      out.push({
        emp: emp,
        produtos: vendidos,
        com_custo: comCusto,
        sem_custo: vendidos - comCusto,
        qtd_total: Math.round(somaQtd),
        qtd_sem_custo: Math.round(qtdSemCusto),
        pct_qtd_sem_custo: somaQtd ? Math.round((qtdSemCusto / somaQtd) * 10000) / 100 : null,
        fat: Math.round(somaFat * 100) / 100,
        custo: Math.round(somaCusto * 100) / 100,
      })
    }

    throw new Error('CUSTO_PERDA::' + JSON.stringify(out))
  },
  function (app) {},
)
