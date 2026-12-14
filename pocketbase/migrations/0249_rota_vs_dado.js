/// <reference path="../pb_data/types.d.ts" />
/**
 * O QUE A ROTA N1 DEVOLVE vs O QUE ESTÁ GRAVADO — 14/12/2026
 * =========================================================
 * Já está provado, na mesma passagem e sem duplicata:
 *   · soma de `custo` em produto_metricas (dez/2026) = 2.256.898,86
 *   · soma agrupada por `codgrupai`, fat > 0        = 2.256.898,86
 *   · linhas sem grupo pai = 0 · loja com fat zero = 0
 *
 * Falta comparar com o que a ROTA devolve (é o que a tela mostra). Se a rota
 * devolver outro número, a diferença está na leitura da rota — não no dado.
 *
 * Esta sonda chama `grupos-arvore?nivel=pai&tipo=cmv` e soma
 * `custo_mes` e `faturamento_mes`. Uma requisição só.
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

    const out = {}
    try {
      const r = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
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
      out.rota = {
        status: r.statusCode,
        n: itens.length,
        fat: Math.round(fat * 100) / 100,
        custo: Math.round(cus * 100) / 100,
        pct: fat ? Math.round((cus / fat) * 10000) / 100 : null,
      }
    } catch (e) {
      out.rota = { erro: String(e).slice(0, 110) }
    }
    out.gravado_esperado = { custo: 2256898.86, fat: 5382473.15 }
    out.diferenca_produto = out.rota.custo
      ? Math.round((out.rota.custo - 2256898.86) * 100) / 100
      : null

    throw new Error('ROTA_VS_DADO::' + JSON.stringify(out))
  },
  function (app) {},
)
