/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA — a rota do N1 responde depois de blindar o `+Inf`? (15/12/2026)
 * =====================================================================
 * O log de produção provava:
 *   [cmv] leitura local falhou: GoError: json: cannot marshal from Go float64
 *   within "/grupos/0/preco_var_ma": unsupported value: +Inf
 *
 * Ou seja: a rota respondia ERRO, a tela ficava na barra em 33% e a grade em
 * R$ 0,00 — exatamente o print do dono.
 *
 * Aqui chamo a rota como o front chama e confiro:
 *   1) HTTP 200?
 *   2) quantos grupos voltaram?
 *   3) a resposta tem número ao lado de cada grupo (% CMV)?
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
    if (!pbUrl || !tok) throw new Error('N1::{"erro":"sem host ou token"}')

    const out = {}
    const t0 = new Date().getTime()
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 280,
      })
      const ms = new Date().getTime() - t0
      const d = r.json || {}
      const gs = d.grupos || []
      out.rodou = {
        ms: ms,
        http: r.statusCode,
        grupos: gs.length,
        erro: d.erro ? String(d.erro).slice(0, 110) : null,
      }
      /* quais grupos vieram, com o % CMV que a nuvem vai exibir */
      const amostra = []
      for (const g of gs.slice(0, 8)) {
        amostra.push({
          grupo: String(g.grupo || '').slice(0, 18),
          cmv: g.cmv_mes,
          fat: g.faturamento_mes,
          custo: g.custo_mes,
        })
      }
      out.amostra = amostra
      /* algum valor não-finito sobrou? */
      let inf = 0
      for (const g of gs) {
        for (const k in g) {
          const v = g[k]
          if (typeof v === 'number' && (!isFinite(v) || isNaN(v))) {
            inf++
            break
          }
        }
      }
      out.linhas_com_nao_finito = inf
    } catch (e) {
      out.rodou = { ms: new Date().getTime() - t0, erro: String(e).slice(0, 120) }
    }

    throw new Error('N1::' + JSON.stringify(out))
  },
  function (app) {},
)
