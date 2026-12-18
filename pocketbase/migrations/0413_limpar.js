/// <reference path="../pb_data/types.d.ts" />
/**
 * LIMPA o cache pc7 do Perdas/Consumo. Autorizado (item D).
 *
 * ATENCAO: esta migration NAO pode terminar com `throw`. O PocketBase roda
 * migration em transacao e um throw faz ROLLBACK — foi o que aconteceu na
 * primeira tentativa: as 13 chaves "apagadas" voltaram intactas.
 * Registro o que foi feito com console.log e termino normalmente.
 */
migrate(
  function (app) {
    const apagadas = []
    try {
      const regs = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_pc7'", '', 200, 0)
      for (let i = 0; i < regs.length; i++) apagadas.push(regs[i].getString('chave'))
    } catch (e) {
      console.log('[limpar] erro ao listar: ' + String(e))
      return
    }
    let ok = 0
    for (let i = 0; i < apagadas.length; i++) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: apagadas[i] })
        app.delete(r)
        ok++
      } catch (_) {}
    }
    console.log('[limpar] pc7 apagadas=' + ok + ' de ' + apagadas.length)
  },
  function (app) {},
)
