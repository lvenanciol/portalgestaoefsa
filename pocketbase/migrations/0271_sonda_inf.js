/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — de onde sai o `+Inf`? (15/12/2026)
 * =========================================
 * O log de produção, DEPOIS de eu blindar `round2` e `varPct` no hook de
 * grupo-produtos, ainda mostra:
 *
 *   [cmv] leitura local falhou: GoError: json: cannot marshal from Go float64
 *   within "/grupos/0/ticket_var_ma": unsupported value: +Inf
 *
 * Então o valor infinito NÃO nasce no `varPct` — ele já chega pronto. O
 * `varPct` só propaga.
 *
 * A conta do ticket é `faturamento ÷ cupom`. Com cupom 0 o guarda devolve
 * null. Então o infinito tem de vir do FATURAMENTO — e faturamento só fica
 * infinito se o custo unitário for infinito (`unit × qtd`).
 *
 * Esta sonda procura, nos dados gravados, qualquer valor não-finito e mostra
 * qual campo e qual produto.
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = { nao_finitos: [], produtos_afetados: 0, amostra: [] }

    let pg = 0
    let n = 0
    while (pg < 80) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        n++
        const campos = [
          'fat',
          'fat_aa',
          'fat_ma',
          'custo',
          'custo_aa',
          'custo_ma',
          'qtd',
          'qtd_aa',
          'qtd_ma',
        ]
        let sujo = null
        for (const c of campos) {
          const v = x.getFloat(c)
          if (v !== null && v !== undefined && (!isFinite(v) || isNaN(v))) {
            sujo = c + '=' + String(v)
            break
          }
        }
        /* o ticket/venda média é derivado: simulo a conta da rota */
        if (!sujo) {
          const fat = Number(x.getFloat('fat')) || 0
          const cupM = Number(x.getInt('cup_ma')) || 0
          const fatMA = Number(x.getFloat('fat_ma')) || 0
          if (cupM && !isFinite(fatMA / cupM)) sujo = 'ticket_ma=Inf'
          const qtdMA = Number(x.getFloat('qtd_ma')) || 0
          if (!sujo && qtdMA && !isFinite(fatMA / qtdMA)) sujo = 'preco_ma=Inf'
          if (!sujo && fat && !isFinite(fat)) sujo = 'fat=Inf'
        }
        if (sujo) {
          out.produtos_afetados++
          if (out.amostra.length < 10) {
            out.amostra.push({
              codprod: x.getInt('codprod'),
              codemp: x.getInt('codemp'),
              campo: sujo,
              fat: String(x.getFloat('fat')),
              fat_ma: String(x.getFloat('fat_ma')),
              cup_ma: x.getInt('cup_ma'),
              qtd_ma: String(x.getFloat('qtd_ma')),
            })
          }
        }
      }
      if (lote.length < 1000) break
      pg++
    }
    out.total_produtos = n

    throw new Error('INF::' + JSON.stringify(out))
  },
  function (app) {},
)
