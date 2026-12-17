/// <reference path="../pb_data/types.d.ts" />
/** SONDA: o que a coluna "Valor atualizado" do Juridico mostra hoje. SO MEDICAO. */
migrate(
  function (app) {
    const out = { total: 0, amostras: [], divergentes: 0, somaConfere: 0 }
    let regs = []
    try {
      regs = $app.findRecordsByFilter('juridicos', '', '-created', 40, 0)
    } catch (e) {
      throw new Error('ERR::' + String(e))
    }
    out.total = regs.length
    const num = function (v) {
      const n = Number(v)
      return isFinite(n) ? n : 0
    }
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      const base = num(r.get('valor_base')) || num(r.get('valor_causa'))
      const corrig = num(r.get('valor_corrigido'))
      const juros = num(r.get('juros'))
      const multa = num(r.get('multa'))
      const gravado = num(r.get('valor_atualizado'))
      const soma = corrig + juros + multa
      const somaComBase = base + corrig + juros + multa
      if (gravado > 0) {
        const difGravadoVsSoma = Math.abs(gravado - soma)
        const difGravadoVsSomaBase = Math.abs(gravado - somaComBase)
        if (difGravadoVsSoma > 0.01) out.divergentes++
        if (difGravadoVsSomaBase <= 0.01) out.somaConfere++
      }
      if (i < 6) {
        out.amostras.push({
          id: r.id.slice(0, 6),
          base: base,
          corrig: corrig,
          juros: juros,
          multa: multa,
          gravado: gravado,
          soma_cjm: Math.round(soma * 100) / 100,
          soma_base_cjm: Math.round(somaComBase * 100) / 100,
        })
      }
    }
    throw new Error('JUR::' + JSON.stringify(out))
  },
  function (app) {},
)
