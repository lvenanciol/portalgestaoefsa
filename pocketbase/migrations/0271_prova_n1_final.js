/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA FINAL — a rota do N1 responde? (15/12/2026)
 * ================================================
 * Uma única chamada, direto ao ponto. O log de produção mostrava
 * `json: cannot marshal ... +Inf` a cada abertura do N1; a tela ficava em 33%.
 *
 * Se esta chamada voltar HTTP 200 com grupos e SEM campo não-finito, o item (a)
 * está provado. Se voltar o mesmo erro, a blindagem não pegou.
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
    if (!pbUrl || !tok) throw new Error('PROVA_N1::{"erro":"sem host ou token"}')

    const out = {}
    const t0 = new Date().getTime()
    try {
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 150,
      })
      const gs = (r.json && r.json.grupos) || []
      out.http = r.statusCode
      out.ms = new Date().getTime() - t0
      out.grupos = gs.length
      out.erro = r.json && r.json.erro ? String(r.json.erro).slice(0, 100) : null
      /* o primeiro grupo, com o % CMV que a nuvem vai exibir */
      if (gs.length) {
        out.primeiro = {
          grupo: String(gs[0].grupo || '').slice(0, 20),
          cmv_mes: gs[0].cmv_mes,
          faturamento: gs[0].faturamento_mes,
          custo: gs[0].custo_mes,
        }
      }
      /* sobrou algum valor não-finito na resposta? */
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
      out.linhas_nao_finitas = inf
    } catch (e) {
      out.http = 'excecao'
      out.ms = new Date().getTime() - t0
      out.erro = String(e).slice(0, 120)
    }

    throw new Error('PROVA_N1::' + JSON.stringify(out))
  },
  function (app) {},
)
