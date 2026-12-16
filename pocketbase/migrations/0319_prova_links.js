/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA do fluxo: a rota grava progresso em ETAPAS durante a execucao?
 * Chama a rota e le a chave varias vezes durante ela, para ver a evolucao.
 * Termina sem throw (nao precisa rollback).
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1
    const chave = 'casafruti_des_prog_' + ano + '_' + mes

    /* limpa a chave para ver a evolucao do zero */
    try {
      const velho = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      app.delete(velho)
    } catch (_) {}

    /* dispara a rota em background: nao espero ela terminar */
    let erroRota = ''
    try {
      $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/desempenho?ano=' +
          ano +
          '&mes=' +
          mes +
          '&forcar=1&progresso=1',
        method: 'GET',
        headers: { Authorization: tok },
        /* curto de proposito: a rota continua no servidor depois do timeout */
        timeout: 6,
      })
    } catch (e) {
      erroRota = String(e).slice(0, 40)
    }

    /* le a chave varias vezes */
    const leituras = []
    for (let i = 0; i < 8; i++) {
      try {
        const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        leituras.push({
          t: String(r.getString('gerado_em') || '').slice(11, 19),
          p: String(r.getString('payload') || '').slice(0, 60),
        })
      } catch (_) {
        leituras.push({ t: 'sem registro' })
      }
    }

    console.log(
      '[PROVA-LINKS] rota=' + (erroRota || 'ok') + ' leituras=' + JSON.stringify(leituras),
    )
  },
  function (app) {},
)
