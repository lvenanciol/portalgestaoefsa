/// <reference path="../pb_data/types.d.ts" />
/**
 * Executa a mesma lógica do cron `casafruti_arv_aquecer` UMA vez, para provar
 * que a chave `casafruti_arv_v11_*` passa a existir e que a 2ª leitura vem do cache.
 */
migrate(
  function (app) {
    const out = { gravados: [], erros: [] }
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

    /* só o N1 de cmv de dez/2026, que é o caso medido */
    const chave = 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas'

    /* 1) chama a rota (forcar=1 para garantir payload fresco) */
    let corpo = null
    let ms1 = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      ms1 = new Date().getTime() - t
      if (r.statusCode === 200) corpo = r.json
      else out.erros.push('HTTP ' + r.statusCode)
    } catch (e) {
      out.erros.push('EXC ' + String(e).slice(0, 60))
    }

    /* 2) grava como o cron faz */
    if (corpo && corpo.grupos && corpo.grupos.length) {
      try {
        const col = app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        } catch (_) {}
        if (!rec) {
          rec = new Record(col)
          rec.set('chave', chave)
        }
        rec.set('payload', JSON.stringify(corpo))
        rec.set('gerado_em', new Date().toISOString())
        app.save(rec)
        out.gravados.push(chave + ' (' + corpo.grupos.length + ' grupos, ' + ms1 + 'ms)')
      } catch (e) {
        out.erros.push('gravar: ' + String(e).slice(0, 80))
      }
    }

    /* 3) 2ª chamada — agora deve vir do cache */
    try {
      const t2 = new Date().getTime()
      const r2 = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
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
        idade_min: j2.cache && j2.cache.idade_min,
      }
    } catch (e) {
      out.segunda = { erro: String(e).slice(0, 60) }
    }

    out.primeira_ms = ms1
    throw new Error('PROVA::' + JSON.stringify(out))
  },
  function (app) {},
)
