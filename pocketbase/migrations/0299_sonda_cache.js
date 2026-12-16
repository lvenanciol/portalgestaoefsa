/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 23 — varejo/canais COM e SEM forcar=1
 * ===========================================
 * O cron `varejo_aquecer_cache` chama sempre com `forcar=1`, que ignora o
 * cache da própria rota (TTL 6 h no mês corrente, 24 h nos fechados).
 * Aqui meço a MESMA consulta pelos dois caminhos: cache quente × forçada.
 * Só leitura do cache no primeiro caso.
 */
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

    /* 1) SEM forcar — deve bater no cache e voltar rápido */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/varejo/canais?ano=2026&mes=12&metrica=faturamento',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const j = r.json || {}
      out.sem_forcar = {
        ms: new Date().getTime() - t,
        http: r.statusCode,
        do_cache: j.do_cache === true,
        idade_min: j.cache_idade_min,
        canais: (j.canais || []).length,
      }
    } catch (e) {
      out.sem_forcar = { erro: String(e).slice(0, 50) }
    }

    /* 2) o mesmo para um mês FECHADO (nov/2026) */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/varejo/canais?ano=2026&mes=11&metrica=faturamento',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const j = r.json || {}
      out.nov_sem_forcar = {
        ms: new Date().getTime() - t,
        http: r.statusCode,
        do_cache: j.do_cache === true,
        idade_min: j.cache_idade_min,
        canais: (j.canais || []).length,
      }
    } catch (e) {
      out.nov_sem_forcar = { erro: String(e).slice(0, 50) }
    }

    throw new Error('S23::' + JSON.stringify(out))
  },
  function (app) {},
)
