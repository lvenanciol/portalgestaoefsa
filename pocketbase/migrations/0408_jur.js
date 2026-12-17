/// <reference path="../pb_data/types.d.ts" />
/** SONDA: o que a coluna "Valor atualizado" do Juridico mostra hoje. SO MEDICAO. */
migrate(
  function (app) {
    const out = { total: 0, amostras: [], divergentes: 0, confere_gravado: 0, confere_soma_cjm: 0 }
    let regs = []
    try {
      regs = app.findRecordsByFilter('juridicos', '', '-created', 40, 0)
    } catch (e) {
      throw new Error('ERR::' + String(e))
    }
    out.total = regs.length
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const n = function (v) {
        const x = Number(v)
        return isFinite(x) ? x : 0
      }
      const base = n(r.get('valor_base')) || n(r.get('valor_causa'))
      const corrig = n(r.get('valor_corrigido'))
      const juros = n(r.get('juros'))
      const multa = n(r.get('multa'))
      const gravado = n(r.get('valor_atualizado'))
      const somaCJM = corrig + juros + multa
      const somaBaseCJM = base + corrig + juros + multa
      if (gravado > 0) {
        if (Math.abs(gravado - somaBaseCJM) <= 0.01) out.confere_gravado++
        if (Math.abs(somaBaseCJM - somaCJM) <= 0.01) out.confere_soma_cjm++
        if (Math.abs(gravado - somaBaseCJM) > 0.01) out.divergentes++
      }
      if (i < 6) {
        out.amostras.push({
          id: String(r.id).slice(0, 6),
          base: base,
          corrig: corrig,
          juros: juros,
          multa: multa,
          gravado: gravado,
          soma_cjm: Math.round(somaCJM * 100) / 100,
          soma_base_cjm: Math.round(somaBaseCJM * 100) / 100,
        })
      }
    }
    throw new Error('JUR::' + JSON.stringify(out))
  },
  function (app) {},
)
