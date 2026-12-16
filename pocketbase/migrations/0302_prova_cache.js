/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA — N1 duas vezes: a 1ª calcula e grava, a 2ª lê do cache.
 * Se o cache funcionar, a 2ª é ordens de magnitude mais rápida.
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
    const url = pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv'

    const out = {}
    /* 1ª: sem forcar, cache provavelmente vazio -> calcula e deve GRAVAR */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const j = r.json || {}
      out.primeira = {
        ms: new Date().getTime() - t,
        http: r.statusCode,
        grupos: (j.grupos || []).length,
        cacheHit: j.cache && j.cache.hit === true,
      }
    } catch (e) {
      out.primeira = { erro: String(e).slice(0, 60) }
    }

    /* a chave foi gravada? */
    try {
      const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas',
      })
      out.chave_gravada = true
      out.gerado_em = r.getString('gerado_em')
      out.payload_kb = Math.round(String(r.getString('payload') || '').length / 1024)
    } catch (e) {
      out.chave_gravada = false
      out.erro_chave = String(e).slice(0, 60)
    }

    /* 2ª: agora deve vir do cache */
    try {
      const t2 = new Date().getTime()
      const r2 = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const j2 = r2.json || {}
      out.segunda = {
        ms: new Date().getTime() - t2,
        http: r2.statusCode,
        grupos: (j2.grupos || []).length,
        cacheHit: j2.cache && j2.cache.hit === true,
        idade: j2.cache && j2.cache.idade_min,
      }
    } catch (e) {
      out.segunda = { erro: String(e).slice(0, 60) }
    }

    throw new Error('PROVA::' + JSON.stringify(out))
  },
  function (app) {},
)
