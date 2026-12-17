/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL da etapa 2: dispara /estoques e le o log do mapa.
 * Termina sem throw (so dispara).
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/estoques?empresa=1&cobertura=0',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const j = r.json || {}
      const itens = j.itens || []
      let com = 0
      let sem = 0
      let vTot = 0
      for (const it of itens) {
        if (Number(it.custo) > 0.01) com++
        else sem++
        vTot += Number(it.valor_estoque) || 0
      }
      console.log(
        '[PROVA-E2] http=' +
          r.statusCode +
          ' itens=' +
          itens.length +
          ' com_custo=' +
          com +
          ' sem_custo=' +
          sem +
          ' valor=' +
          Math.round(vTot * 100) / 100,
      )
    } catch (e) {
      console.log('[PROVA-E2] EXC ' + String(e).slice(0, 90))
    }
  },
  function (app) {},
)
