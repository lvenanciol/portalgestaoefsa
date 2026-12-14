/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — DATA DE CUSTO MAIS RECENTE POR EMPRESA (14/12/2026)
 * ==========================================================
 * Uma consulta por empresa, ordenada por data decrescente e limitada a 1
 * registro. Barato (usa índice) e responde a única pergunta que importa:
 * **o custo desta loja chega a dezembro/2026?**
 *
 * Se a maior `data_ref` válida for anterior ao mês consultado, a tela não
 * encontra custo na data da venda e mostra R$ 0 — que é exatamente o
 * sintoma das lojas 8, 9, 10, 12 e 13 (custo ~0 com faturamento alto).
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    const out = []

    for (const emp of EMPRESAS) {
      let maxD = ''
      let existe = false
      try {
        const lote = app.findRecordsByFilter(
          'casafruti_custo',
          'codemp = ' + emp + " && data_ref <= '2026-12-14' && data_ref >= '2020-01-01'",
          '-data_ref',
          1,
          0,
        )
        if (lote && lote.length) {
          existe = true
          maxD = String(lote[0].getString('data_ref') || '')
        }
      } catch (e) {
        out.push({ emp: emp, erro: String(e).slice(0, 60) })
        continue
      }
      out.push({ emp: emp, tem: existe, max: maxD })
    }

    throw new Error('CUSTO_MAX::' + JSON.stringify(out))
  },
  function (app) {},
)
