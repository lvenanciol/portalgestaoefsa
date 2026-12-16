/// <reference path="../pb_data/types.d.ts" />
/** SONDA 14 — a data no hook e a carga do custo. Só leitura. */
migrate(
  function (app) {
    const out = {}

    /* 1) a data: o hook implantado responde o quê, cru? */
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
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=100000&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      const j = r.json || {}
      out.resp = { chaves: Object.keys(j), data: j.atualizado_em }
    } catch (e) {
      out.resp = 'erro'
    }

    /* 2) o custo em produto_metricas: tem origem rastreada? */
    try {
      const r = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612' && codgrupo = 100100",
        '-fat',
        1,
        0,
      )
      if (r && r.length) {
        const campos = r[0].collection().fields.map(function (f) {
          return f.name
        })
        out.campos_produto_metricas = campos
      }
    } catch (e) {
      out.campos_produto_metricas = 'erro ' + String(e).slice(0, 60)
    }

    /* 3) como a carga grava o custo: procurar a rota que alimenta */
    try {
      const c = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_custo_ponteiro',
      })
      if (c) out.ponteiro = { payload: String(c.getString('payload') || '').slice(0, 120) }
    } catch (_) {}

    throw new Error('S14::' + JSON.stringify(out))
  },
  function (app) {},
)
