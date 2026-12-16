/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA do N3 e do N4: os subgrupos e produtos têm os campos que a nuvem le?
 * Replica o calculo exato do componente.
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
        url: pbUrl + '/backend/v1/casafruti/inventario?empresa=11',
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
    out.grupos_pai = gp.length
    out.grupos_filho = gf.length
    out.itens = itens.length

    /* pega o maior grupo pai e lista os subgrupos dele (N3) */
    let maior = null
    for (const g of gp) {
      const v = (Number(g.estoque_antes) || 0) + (Number(g.liquido) || 0)
      if (!maior || v > maior.v) maior = { g: g, v: v }
    }
    if (maior) {
      const subs = gf.filter(function (f) {
        return String(f.codpai) === String(maior.g.cod)
      })
      const nuvem3 = []
      for (const x of subs) {
        const ea = Number(x.estoque_antes) || 0
        const lq = Number(x.liquido) || 0
        const depois = ea ? ea + lq : 0
        if (!(depois > 0)) continue
        nuvem3.push({
          n: String(x.nome || '').slice(0, 14),
          depois: Math.round(depois * 100) / 100,
          quebra: x.perc_quebra,
        })
      }
      nuvem3.sort(function (a, b) {
        return b.depois - a.depois
      })
      out.n3_pai = String(maior.g.nome || '')
      out.n3_subs_total = subs.length
      out.n3_com_valor = nuvem3.length
      out.n3_top4 = nuvem3.slice(0, 4)

      /* N4: os produtos de um subgrupo */
      if (subs.length) {
        const alvo = subs[0]
        const prods = itens.filter(function (x) {
          return String(x.codgrupo) === String(alvo.cod)
        })
        const nuvem4 = []
        for (const x of prods) {
          const qd = Number(x.div_qtd)
          const cu = Number(x.custo_unit) || 0
          const div = isFinite(qd) && cu ? qd * cu : Number(x.div_valor) || 0
          const qInv = Number(x.qtd_inventario)
          const depois = isFinite(qInv) && cu ? qInv * cu : 0
          if (!(depois > 0)) continue
          nuvem4.push({
            n: String(x.descrprod || '').slice(0, 14),
            depois: Math.round(depois * 100) / 100,
            div: Math.round(div * 100) / 100,
          })
        }
        nuvem4.sort(function (a, b) {
          return b.depois - a.depois
        })
        out.n4_sub = String(alvo.nome || '')
        out.n4_prods_total = prods.length
        out.n4_com_valor = nuvem4.length
        out.n4_top4 = nuvem4.slice(0, 4)
      }
    }

    throw new Error('P::' + JSON.stringify(out))
  },
  function (app) {},
)
