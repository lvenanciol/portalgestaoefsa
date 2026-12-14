/// <reference path="../pb_data/types.d.ts" />
/**
 * A ROTA DEVOLVE GRUPO REPETIDO? — 14/12/2026
 * ===========================================
 * MEDIDO: somando a rota grupo a grupo e comparando com o gravado, a
 * diferença é ZERO em todos os grupos. Mas a soma simples de
 * `custo_mes` sobre a resposta da rota dá R$ 658,30 A MAIS que a soma
 * gravada.
 *
 * Isso só é possível se a resposta tiver o MESMO `codgrupo` em mais de uma
 * linha — e aí meu mapa por codgrupo sobrescreve, escondendo a duplicata.
 *
 * Esta sonda conta as linhas, os codgrupos distintos e mostra repetidos.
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

    const r = $http.send({
      url:
        pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&forcar=1',
      method: 'GET',
      headers: { Authorization: tok },
      timeout: 200,
    })
    const d = r.json || {}
    const itens = d.grupos || d.itens || d.rows || []

    const contagem = {}
    const linhas = []
    let soma = 0
    for (const g of itens) {
      const k = String(g.codgrupo)
      contagem[k] = (contagem[k] || 0) + 1
      const c = Number(g.custo_mes) || 0
      soma += c
      linhas.push({
        cod: k,
        grupo: String(g.grupo || '').slice(0, 20),
        custo: Math.round(c * 100) / 100,
      })
    }

    const repetidos = []
    for (const k in contagem) if (contagem[k] > 1) repetidos.push({ cod: k, vezes: contagem[k] })

    throw new Error(
      'DUP_ROTA::' +
        JSON.stringify({
          linhas: itens.length,
          distintos: Object.keys(contagem).length,
          soma_simples: Math.round(soma * 100) / 100,
          repetidos: repetidos,
          amostra: linhas.slice(0, 14),
        }),
    )
  },
  function (app) {},
)
