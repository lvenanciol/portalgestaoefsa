/// <reference path="../pb_data/types.d.ts" />
/** Lê o TRECHO FINAL do hook usando a própria rota de arquivos do Skip Cloud. */
migrate(
  function (app) {
    const out = {}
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

    /* 1) o N2 real: pegar as 6 linhas com TODAS as chaves, p/ ver se custo_mes vem */
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=faturamento',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const j = r.json || {}
      const gs = j.grupos || []
      out.n2_faturamento_chaves = gs.length ? Object.keys(gs[0]) : []
      out.n2_faturamento_linha = gs.length ? gs[0] : null
    } catch (e) {
      out.n2_faturamento_chaves = 'erro ' + String(e).slice(0, 70)
    }

    /* 2) o mesmo com tipo=cmv */
    try {
      const r2 = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const j2 = r2.json || {}
      const g2 = j2.grupos || []
      out.n2_cmv_chaves = g2.length ? Object.keys(g2[0]) : []
      out.n2_cmv_linha = g2.length ? g2[0] : null
    } catch (e) {
      out.n2_cmv_chaves = 'erro ' + String(e).slice(0, 70)
    }

    throw new Error('TRECHO::' + JSON.stringify(out))
  },
  function (app) {},
)
