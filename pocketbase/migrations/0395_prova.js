/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DAS ROTAS NOVAS — chama as duas e mostra o numero. SO LEITURA.
 * N1: /sem-custo-lojas  ·  N2: /sem-custo-itens?empresa=1
 */
migrate(
  function (app) {
    let base = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
      base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const out = {}
    try {
      const r1 = $http.send({
        url: base + '/backend/v1/casafruti/sem-custo-lojas?ano=2026&mes=11&meses=3',
        method: 'GET',
        headers: { Authorization: tk },
        timeout: 280,
      })
      out.http_n1 = r1.statusCode
      const j1 = r1.json || {}
      out.n1 = {
        ok: j1.ok,
        total_distintos: j1.total_produtos_distintos,
        lojas: (j1.lojas || []).length,
        top: (j1.lojas || []).slice(0, 4),
        erro: j1.erro,
      }
    } catch (e) {
      out.http_n1 = 'err ' + String(e).slice(0, 70)
    }

    try {
      const r2 = $http.send({
        url: base + '/backend/v1/casafruti/sem-custo-itens?ano=2026&mes=11&empresa=1&meses=3',
        method: 'GET',
        headers: { Authorization: tk },
        timeout: 280,
      })
      out.http_n2 = r2.statusCode
      const j2 = r2.json || {}
      out.n2 = {
        ok: j2.ok,
        qtd: j2.qtd,
        erro: j2.erro,
        amostra: (j2.itens || []).slice(0, 3),
      }
    } catch (e) {
      out.http_n2 = 'err ' + String(e).slice(0, 70)
    }

    throw new Error('TSC::' + JSON.stringify(out))
  },
  function (app) {},
)
