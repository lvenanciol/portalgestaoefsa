/// <reference path="../pb_data/types.d.ts" />
/**
 * DE ONDE VÊM OS R$ 658,30 — 14/12/2026
 * =====================================
 * MEDIDO agora, depois do realinhamento (faturamento já idêntico):
 *   N1 (rota)  custo 2.257.557,16
 *   N3 (produto_metricas)  custo 2.256.898,86
 *   diferença  R$ 658,30
 *
 * E o que está GRAVADO em cmv_grupo (nível pai) soma 2.256.898,86 — igual ao
 * N3. Ou seja: a rota NÃO devolve simplesmente o que está gravado; ela soma
 * mais R$ 658,30 por conta própria.
 *
 * Duas possibilidades:
 *   (A) a rota soma também os grupos FILHO (dupla contagem de um subconjunto);
 *   (B) a rota lê `casafruti_custo` para algum grupo que ficou sem valor.
 *
 * Esta sonda compara, grupo a grupo, o que a rota devolve com o que está
 * gravado — e aponta exatamente quais grupos carregam a diferença.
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

    /* o que a rota devolve, por grupo */
    const daRota = {}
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
      for (const g of itens) {
        daRota[String(g.codgrupo)] = Math.round((Number(g.custo_mes) || 0) * 100) / 100
      }
    } catch (e) {
      throw new Error('ROTA_FALHOU::' + String(e).slice(0, 100))
    }

    /* o que está gravado, por grupo (nível pai), somando as lojas */
    const gravado = {}
    let pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '202612' && nivel = 'pai'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const y of lote) {
        const k = String(y.getInt('codgrupo'))
        gravado[k] = (gravado[k] || 0) + (Number(y.getFloat('custo_mes')) || 0)
      }
      if (lote.length < 1000) break
      pg++
    }

    const difs = []
    let total = 0
    for (const k in daRota) {
      const a = daRota[k]
      const b = Math.round((gravado[k] || 0) * 100) / 100
      const d2 = Math.round((a - b) * 100) / 100
      total += d2
      if (Math.abs(d2) > 0.005) difs.push({ grupo: k, rota: a, gravado: b, dif: d2 })
    }

    throw new Error(
      'DIF_POR_GRUPO::' +
        JSON.stringify({
          grupos_com_diferenca: difs.length,
          total_diferenca: Math.round(total * 100) / 100,
          detalhe: difs,
        }),
    )
  },
  function (app) {},
)
