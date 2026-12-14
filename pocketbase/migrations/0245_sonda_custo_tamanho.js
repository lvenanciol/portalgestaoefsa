/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 5 — TAMANHO REAL DA TABELA DE CUSTO POR EMPRESA (14/12/2026)
 * ==================================================================
 * A sonda 4 mostrou que cinco lojas têm 99,7% dos produtos de dez/2026 SEM
 * custo (emp8 99,72% · emp9 99,73% · emp10 99,75% · emp12 99,69% · emp13
 * 99,71%) contra 27-45% nas lojas 1, 3, 4, 6.
 *
 * A pergunta que falta: essas cinco lojas têm a tabela de custo VAZIA?
 * Se emp12 vende 6.155 produtos no mês e tem só alguns milhares de linhas de
 * custo, ~99% dos produtos ficam sem custo — que é exatamente o sintoma.
 *
 * `app.countRecords` usa o índice, é barato. Uma consulta por empresa.
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let n = -1
      let erro = ''
      try {
        n = app.countRecords('casafruti_custo', 'codemp = ' + emp)
      } catch (e) {
        erro = String(e).slice(0, 70)
      }
      /* produtos distintos com custo em dez/2026 (o que o mês precisa) */
      let prodComCustoNoMes = -1
      try {
        prodComCustoNoMes = app.countRecords(
          'casafruti_custo',
          'codemp = ' + emp + " && data_ref >= '2026-01-01' && data_ref <= '2026-12-14'",
        )
      } catch (e2) {
        prodComCustoNoMes = -2
      }
      out.push({ emp: emp, linhas_custo: n, linhas_2026: prodComCustoNoMes, erro: erro })
    }

    throw new Error('CUSTO_TAMANHO::' + JSON.stringify(out))
  },
  function (app) {},
)
