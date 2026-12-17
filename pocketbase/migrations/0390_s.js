/// <reference path="../pb_data/types.d.ts" />
/**
 * Inspeciona o payload do card de dez/26: o que cada loja tem em
 * `faturamento_aa` e qual e o total. SO LEITURA.
 */
migrate(
  function (app) {
    const out = { chaves: [], por_loja: [], total_aa: 0 }
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des10_2026_12_todas',
      })
    } catch (_) {}
    if (!rec) {
      /* lista as chaves des10 para ver o nome certo */
      try {
        const rs = app.findRecordsByFilter('sankhya_cache', "chave ~ 'des10'", 'chave', 20, 0)
        for (const r of rs || []) out.chaves.push(r.getString('chave'))
      } catch (_) {}
      throw new Error('S::' + JSON.stringify(out))
    }
    out.gerado_em = rec.getString('gerado_em')
    try {
      const g = JSON.parse(rec.getString('payload') || '{}')
      const ls = g.lojas || []
      let tot = 0
      for (const l of ls) {
        out.por_loja.push({
          loja: l.codemp,
          aa: l.faturamento_aa,
          fat: l.faturamento,
        })
        tot += Number(l.faturamento_aa) || 0
      }
      out.total_aa = Math.round(tot * 100) / 100
      out.tem_fonte = ls.length ? ls[0].fonte_aa || null : null
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    throw new Error('S::' + JSON.stringify(out))
  },
  function (app) {},
)
