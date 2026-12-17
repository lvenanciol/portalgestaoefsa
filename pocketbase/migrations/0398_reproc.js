/// <reference path="../pb_data/types.d.ts" />
/**
 * REPROCESSA O `sem-custo-resumo` DE TODAS AS COMPETENCIAS COM DADOS.
 *
 * Item (e) do dono: "reprocessar sem-custo-resumo das outras competencias —
 * so nov/26 de FRUTAS/HORTIFRUTI rodou".
 *
 * A correcao de 17/12 passou a contar PRODUTO DISTINTO (conjunto de CODPROD)
 * e a exigir `fat > 0` naquela loja. Mas o valor GRAVADO so muda quando a rota
 * roda com `?recarregar=1` — senao ela devolve o que ja esta na tabela.
 *
 * Aqui: descubro as competencias que TEM produto_metricas e chamo a rota uma
 * vez por competencia. `?recarregar=1` forca a varredura.
 */
migrate(
  function (app) {
    /* 1. quais competencias existem de verdade */
    const periodos = []
    try {
      const rs = app.findRecordsByFilter('casafruti_produto_metricas', '', 'periodo', 1, 0)
      if (rs && rs.length) periodos.push(rs[0].getString('periodo'))
    } catch (_) {}
    /* lista fixa das que ja conheco + a descoberta */
    const alvos = {}
    for (const p of ['202511', '202512', '202610', '202611', '202612']) alvos[p] = 1
    for (const p of periodos) if (p) alvos[p] = 1

    let base = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
      base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const res = []
    for (const per of Object.keys(alvos).sort()) {
      let st = 0
      let linhas = 0
      let qtdFr = null
      try {
        const r = $http.send({
          url: base + '/backend/v1/casafruti/sem-custo-resumo?periodo=' + per + '&recarregar=1',
          method: 'GET',
          headers: { Authorization: tk },
          timeout: 280,
        })
        st = r.statusCode
        const j = r.json || {}
        linhas = j.gravados || 0
      } catch (e) {
        st = -1
      }
      /* le FRUTAS (10100 filho) dessa competencia para provar */
      try {
        const r2 = app.findFirstRecordByFilter(
          'casafruti_sem_custo_resumo',
          "periodo = '" + per + "' && nivel = 'filho' && codgrupo = 10100",
        )
        qtdFr = r2.getFloat('qtd_sem_custo')
      } catch (_) {}
      res.push({ periodo: per, http: st, gravados: linhas, frutas: qtdFr })
    }
    throw new Error('RE::' + JSON.stringify(res))
  },
  function (app) {},
)
