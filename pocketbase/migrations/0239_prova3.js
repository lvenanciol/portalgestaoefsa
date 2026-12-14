/// <reference path="../pb_data/types.d.ts" />
/** PROVA — N1 vs soma de todos os N2 (sem recorte de pai). Sonda temporária. */
migrate(
  function (app) {
    let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (!pbUrl || pbUrl.indexOf('http') !== 0) {
      pbUrl = ''
      try {
        const st = app.settings()
        const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
        if (host && host.indexOf('http') === 0) {
          const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
          pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
        }
      } catch (_) {}
    }
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    function soma(url) {
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      const d = r.json || {}
      const itens = d.grupos || d.itens || d.rows || []
      let fat = 0
      let cus = 0
      for (const g of itens) {
        fat += Number(g.faturamento_mes) || 0
        cus += Number(g.custo_mes) || 0
      }
      return {
        n: itens.length,
        fat: Math.round(fat * 100) / 100,
        custo: Math.round(cus * 100) / 100,
        pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
      }
    }

    const out = {}
    out.N1 = soma(
      pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
    )
    /* N2 de cada grupo pai, somado — é assim que a tela fecha o consolidado */
    try {
      const r1 = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
      const d1 = r1.json || {}
      const pais = d1.grupos || d1.itens || d1.rows || []
      let fatT = 0
      let cusT = 0
      let nT = 0
      const detalhe = []
      for (const p of pais) {
        const s = soma(
          pbUrl +
            '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&tipo=cmv&forcar=1&pai=' +
            p.codgrupo,
        )
        fatT += s.fat
        cusT += s.custo
        nT += s.n
        detalhe.push({ pai: p.codgrupo, n: s.n, fat: s.fat, custo: s.custo, pct: s.pct })
      }
      out.N2_somado = {
        pais: pais.length,
        n: nT,
        fat: Math.round(fatT * 100) / 100,
        custo: Math.round(cusT * 100) / 100,
        pct: fatT ? Math.round((cusT / fatT) * 10000) / 100 : null,
      }
      out.detalhe = detalhe
    } catch (e) {
      out.N2_somado = { erro: String(e).slice(0, 90) }
    }

    throw new Error('PROVA3::' + JSON.stringify(out))
  },
  function (app) {},
)
