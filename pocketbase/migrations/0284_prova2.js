/// <reference path="../pb_data/types.d.ts" />
/** PROVA — uma rota só, com cache: N2 de HORTIFRUTI. Só leitura. */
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
    const out = {}
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const j = r.json || {}
      const lista = j.grupos || []
      let fat = 0
      let cus = 0
      let sem = 0
      for (const x of lista) {
        fat += Number(x.faturamento_mes) || 0
        if (x.custo_mes === undefined || x.custo_mes === null) sem++
        else cus += Number(x.custo_mes) || 0
      }
      out.n2_horti = {
        http: r.statusCode,
        n: lista.length,
        sem_campo_custo: sem,
        fat: Math.round(fat * 100) / 100,
        cus: Math.round(cus * 100) / 100,
        cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
      }
      out.primeira = lista.length
        ? { g: lista[0].grupo, fat: lista[0].faturamento_mes, cus: lista[0].custo_mes }
        : null
    } catch (e) {
      out.n2_horti = { erro: String(e).slice(0, 80) }
    }
    throw new Error('PROVA::' + JSON.stringify(out))
  },
  function (app) {},
)
