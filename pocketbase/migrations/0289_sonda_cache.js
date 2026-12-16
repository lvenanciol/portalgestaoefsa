/// <reference path="../pb_data/types.d.ts" />
/** SONDA 12 — cache vazio do N3 e a ausência da data. Só leitura. */
migrate(
  function (app) {
    const out = {}

    /* 1) existe cache gp v5 para AVES? está vazio? */
    try {
      const c = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_gp_v5_2026_12_g100100_cmv_todas_todas_sc0',
      })
      if (c) {
        const g = JSON.parse(c.getString('payload') || '{}')
        out.cache_aves = {
          existe: true,
          gerado_em: c.getString('gerado_em'),
          idade_min: Math.round(
            (Date.now() - new Date(c.getString('gerado_em') || 0).getTime()) / 60000,
          ),
          produtos: (g.produtos || []).length,
          ok: g.ok,
        }
      } else {
        out.cache_aves = { existe: false }
      }
    } catch (e) {
      out.cache_aves = 'erro ' + String(e).slice(0, 60)
    }

    /* 2) TODOS os caches gp v5 e quantos estão vazios */
    try {
      const l = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_gp_v5'",
        '-updated',
        60,
        0,
      )
      let vazios = 0
      const lista = []
      for (const r of l) {
        let n = -1
        try {
          const g = JSON.parse(r.getString('payload') || '{}')
          n = (g.produtos || []).length
        } catch (_) {}
        if (n === 0) vazios++
        lista.push({ chave: String(r.getString('chave')).replace('casafruti_gp_v5_', ''), n: n })
      }
      out.caches_v5 = { total: l.length, vazios: vazios, amostra: lista.slice(0, 8) }
    } catch (e) {
      out.caches_v5 = 'erro ' + String(e).slice(0, 60)
    }

    /* 3) o hook implantado tem a data? procurar em sankhya_cache o .skip.config */
    try {
      const cols = app.findAllCollections ? null : null
    } catch (_) {}

    /* 4) a nuvem do N1: resposta crua */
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
    try {
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      out.nuvem_crua = JSON.stringify(r.json || {}).slice(0, 320)
    } catch (e) {
      out.nuvem_crua = 'erro'
    }

    throw new Error('S12::' + JSON.stringify(out))
  },
  function (app) {},
)
