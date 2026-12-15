/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — quanto tempo a rota do N1 leva de verdade? (15/12/2026)
 * ==============================================================
 * O print do dono: tela travada em "33% · etapa 1 de 3" com a grade em
 * R$ 0,00, três minutos depois ainda igual.
 *
 * Duas hipóteses, e preciso saber qual é:
 *   (A) a rota demora (e a barra fica em 1/3 porque `buscarGrupos(1)` nunca
 *       avança `etapaCarga` — o efeito do N1 não mexe nesse estado);
 *   (B) a rota falha e o erro não aparece.
 *
 * Meço as duas coisas: tempo e conteúdo da resposta da rota `nivel=pai`.
 *
 * SOMENTE LEITURA.
 */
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
    if (!pbUrl || !tok) {
      throw new Error('TEMPO::{"erro":"sem host ou token"}')
    }

    const out = {}

    /* 1) rota do N1 em modo CMV, sem cache, com todas as lojas */
    const t0 = new Date().getTime()
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 300,
      })
      const t1 = new Date().getTime()
      const d = r.json || {}
      const gs = d.grupos || []
      out.N1_pai = {
        ms: t1 - t0,
        http: r.statusCode,
        grupos: gs.length,
        amostra: gs.slice(0, 3).map(function (g) {
          return {
            cod: g.codgrupo,
            grupo: String(g.grupo || '').slice(0, 22),
            fat: g.faturamento_mes,
            cmv: g.cmv_mes,
            custo: g.custo_mes,
          }
        }),
        erro: d.erro ? String(d.erro).slice(0, 90) : null,
      }
    } catch (e) {
      out.N1_pai = { ms: new Date().getTime() - t0, erro: String(e).slice(0, 110) }
    }

    /* 2) a rota da nuvem (deve ser instantânea) */
    const t2 = new Date().getTime()
    try {
      const r2 = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 120,
      })
      const t3 = new Date().getTime()
      const d2 = r2.json || {}
      out.nuvem = {
        ms: t3 - t2,
        http: r2.statusCode,
        grupos: (d2.grupos || []).length,
      }
    } catch (e) {
      out.nuvem = { ms: new Date().getTime() - t2, erro: String(e).slice(0, 110) }
    }

    /* 3) quanto dado a rota precisa varrer */
    let pg = 0
    let nProd = 0
    const t4 = new Date().getTime()
    while (pg < 80) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      nProd += lote.length
      if (lote.length < 1000) break
      pg++
    }
    out.varredura_local = { produtos: nProd, ms: new Date().getTime() - t4 }

    throw new Error('TEMPO::' + JSON.stringify(out))
  },
  function (app) {},
)
