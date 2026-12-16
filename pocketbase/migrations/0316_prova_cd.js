/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA dos itens (c) e (d):
 *  - no N2/N3, o filtro usa qtd_faltas/qtd_sobras/liquido
 *  - no N4, usa div_valor/div_qtd
 * Mede quantas linhas cada filtro deixa em cada nivel (nao pode ser zero).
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

    let j = {}
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=12',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      j = r.json || {}
    } catch (e) {
      throw new Error('P::{"erro":"rota"}')
    }
    const gp = j.grupos_pai || []
    const gf = j.grupos_filho || []
    const itens = j.itens || []

    /* N2 — grupos */
    out.n2 = {
      total: gp.length,
      menos: gp.filter(function (g) {
        return (Number(g.qtd_faltas) || 0) > 0
      }).length,
      mais: gp.filter(function (g) {
        return (Number(g.qtd_sobras) || 0) > 0
      }).length,
      liquido: gp.filter(function (g) {
        return Math.abs(Number(g.liquido) || 0) > 0
      }).length,
    }

    /* N3 — subgrupos de um pai */
    let maior = null
    for (const g of gp) {
      const v = Math.abs(Number(g.liquido) || 0)
      if (!maior || v > maior.v) maior = { g: g, v: v }
    }
    const subs = gf.filter(function (f) {
      return String(f.codpai) === String(maior.g.cod)
    })
    out.n3 = {
      pai: String(maior.g.nome || '').slice(0, 14),
      total: subs.length,
      menos: subs.filter(function (g) {
        return (Number(g.qtd_faltas) || 0) > 0
      }).length,
      mais: subs.filter(function (g) {
        return (Number(g.qtd_sobras) || 0) > 0
      }).length,
      liquido: subs.filter(function (g) {
        return Math.abs(Number(g.liquido) || 0) > 0
      }).length,
    }

    /* N4 — produtos de um subgrupo (filtro por div_valor) */
    if (subs.length) {
      const alvo = subs[0]
      const prods = itens.filter(function (x) {
        return String(x.codgrupo) === String(alvo.cod)
      })
      out.n4 = {
        sub: String(alvo.nome || '').slice(0, 14),
        total: prods.length,
        menos: prods.filter(function (i) {
          return (Number(i.div_valor) || 0) < 0
        }).length,
        mais: prods.filter(function (i) {
          return (Number(i.div_valor) || 0) > 0
        }).length,
        liquido: prods.filter(function (i) {
          return (Number(i.div_qtd) || 0) !== 0 || (Number(i.div_valor) || 0) !== 0
        }).length,
      }
    }

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
