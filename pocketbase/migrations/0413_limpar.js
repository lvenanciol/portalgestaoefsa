/// <reference path="../pb_data/types.d.ts" />
/** LIMPA o cache pc7 do Perdas/Consumo para provar o recalculo. Autorizado (item D). */
migrate(
  function (app) {
    const apagadas = []
    try {
      const regs = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_pc7'", '', 200, 0)
      for (let i = 0; i < regs.length; i++) {
        apagadas.push(regs[i].getString('chave'))
      }
    } catch (e) {
      throw new Error('LIMP::' + String(e))
    }
    for (let i = 0; i < apagadas.length; i++) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: apagadas[i] })
        app.delete(r)
      } catch (_) {}
    }
    throw new Error('LIMP::apagadas=' + apagadas.length + ' :: ' + apagadas.join(','))
  },
  function (app) {},
)
