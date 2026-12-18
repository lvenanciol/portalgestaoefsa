/// <reference path="../pb_data/types.d.ts" />
/**
 * Limpa o cache das DESPESAS e do FLUXO para provar a correcao da janela A.A.
 * Autorizado (item D). NAO termina com throw (rollback).
 */
migrate(
  function (app) {
    const alvos = []
    try {
      const regs = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_desp_' || chave ~ 'casafruti_fluxo_' || chave ~ 'casafruti_cmv_'",
        '',
        400,
        0,
      )
      for (let i = 0; i < regs.length; i++) alvos.push(regs[i].getString('chave'))
    } catch (e) {
      console.log('[limpar2] erro listar: ' + String(e))
      return
    }
    let ok = 0
    for (let i = 0; i < alvos.length; i++) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: alvos[i] })
        app.delete(r)
        ok++
      } catch (_) {}
    }
    console.log('[limpar2] apagadas=' + ok + ' de ' + alvos.length)
  },
  function (app) {},
)
