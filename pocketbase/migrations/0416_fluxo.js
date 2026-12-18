/// <reference path="../pb_data/types.d.ts" />
/** Limpa o cache do FLUXO para provar a correcao da janela A.A. NAO usa throw. */
migrate(
  function (app) {
    let ok = 0
    let total = 0
    try {
      const regs = app.findRecordsByFilter('sankhya_cache', "chave ~ 'fluxo'", '', 200, 0)
      total = regs.length
      const chaves = []
      for (let i = 0; i < regs.length; i++) chaves.push(regs[i].getString('chave'))
      for (let i = 0; i < chaves.length; i++) {
        try {
          const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaves[i] })
          app.delete(r)
          ok++
        } catch (_) {}
      }
    } catch (e) {
      console.log('[limpar fluxo] erro: ' + String(e))
      return
    }
    console.log('[limpar fluxo] apagadas=' + ok + ' de ' + total)
  },
  function (app) {},
)
