/// <reference path="../pb_data/types.d.ts" />
/** SONDA 11 — a grade do N3 de AVES e a data. Só leitura. */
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
    const B = pbUrl + '/backend/v1/casafruti'

    /* 1) a GRADE do N3 de AVES (sem nuvem) — é o que o print diz estar em 0 */
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: B + '/grupo-produtos?ano=2026&mes=12&grupo=100100&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      const j = r.json || {}
      out.grade_n3_aves = {
        http: r.statusCode,
        ms: new Date().getTime() - t,
        n: (j.produtos || []).length,
        total: j.total,
        ok: j.ok,
        erro: j.erro,
        chaves: Object.keys(j).slice(0, 12),
      }
    } catch (e) {
      out.grade_n3_aves = { erro: String(e).slice(0, 90) }
    }

    /* 2) a rota antiga de nuvem tem a chave? Confirma qual hook está no ar */
    try {
      const r2 = $http.send({
        url: B + '/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      const j2 = r2.json || {}
      out.nuvem_chaves = Object.keys(j2)
      out.tem_data = j2.atualizado_em !== undefined
    } catch (e) {
      out.nuvem_chaves = 'erro'
    }

    /* 3) a base: produto_metricas de AVES por LOJA (o filtro de loja corta?) */
    try {
      const l = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202612' && codgrupo = 100100",
        '',
        800,
        0,
      )
      const porEmp = {}
      for (const r of l) {
        const e = r.getInt('codemp')
        porEmp[e] = (porEmp[e] || 0) + 1
      }
      out.aves_por_loja = { total_lido: l.length, porEmp: porEmp }
    } catch (e) {
      out.aves_por_loja = 'erro'
    }

    throw new Error('S11::' + JSON.stringify(out))
  },
  function (app) {},
)
