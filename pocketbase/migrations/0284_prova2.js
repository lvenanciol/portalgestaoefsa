/// <reference path="../pb_data/types.d.ts" />
/** PROVA 2 — depois de a, a.01, a1, a2. Só leitura. */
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
    const B = pbUrl + '/backend/v1/casafruti?x=1'
    const out = {}

    const g = function (rot, url) {
      try {
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const j = r.json || {}
        const lista = j.grupos || j.produtos || []
        let fat = 0
        let cus = 0
        let semCusto = 0
        for (const x of lista) {
          fat += Number(x.faturamento_mes) || 0
          const c = x.custo_mes
          if (c === undefined || c === null) semCusto++
          else cus += Number(c) || 0
        }
        out[rot] = {
          http: r.statusCode,
          n: lista.length,
          linhas_sem_campo_custo: semCusto,
          fat: Math.round(fat * 100) / 100,
          cus: Math.round(cus * 100) / 100,
          cmv_soma: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {
        out[rot] = { erro: String(e).slice(0, 80) }
      }
    }

    /* forcar=1 derruba o cache: quero o dado novo */
    g('N1', B.replace('?x=1', '') + '/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1')
    g(
      'N2_horti',
      B.replace('?x=1', '') +
        '/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv&forcar=1',
    )
    g(
      'N3_bovino',
      B.replace('?x=1', '') + '/grupo-produtos?ano=2026&mes=12&grupo=100200&tipo=cmv&forcar=1',
    )

    throw new Error('PROVA2::' + JSON.stringify(out))
  },
  function (app) {},
)
