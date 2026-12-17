/// <reference path="../pb_data/types.d.ts" />
/**
 * CORRIGE O TIPO 'atual' DO RESUMO
 * ================================
 * MEDIDO: loja 8 com -965.077,08 e loja 9 com -283.035,96 no resumo tipo
 * 'atual'. Estoque nao pode ser negativo — o comparativo "mes anterior" do
 * card leria isso.
 *
 * A rota `estoque-resumo-v2` (que ainda existe) tem o SQL agregado correto
 * para o saldo atual: SUM(TGFEST.ESTOQUE x custo na data) por loja. Chamo ela
 * uma vez para reescrever. Termina sem throw.
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    let http = 0
    let ms = 0
    try {
      const t = new Date().getTime()
      const r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/estoque-resumo-v2?ano=2026&mes=12&tipo_estoque=atual',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 280,
      })
      ms = new Date().getTime() - t
      http = r.statusCode
    } catch (_) {
      http = -1
    }
    console.log('[FIX-ATUAL] http=' + http + ' ms=' + ms)
  },
  function (app) {},
)
