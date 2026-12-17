/// <reference path="../pb_data/types.d.ts" />
/**
 * CMV (e) — a loja 7 (RECREIO) esta com custo parado em 21/10/2026.
 *
 * MEDIDO na sonda anterior: todas as outras 11 empresas tinham 2026-12-16;
 * a 7 ficou quase 2 meses atras. O cron `casafruti_custo_manter` roda 2
 * empresas por noite com ponteiro em `sankhya_cache/cfat_custo_ponteiro`, e
 * claramente nao chegou nela.
 *
 * Aqui: chamo a rota `?custo=carga` para a empresa 7 e relato o efeito.
 */
migrate(
  function (app) {
    let base = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
      base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const antes = ''
    let ant = ''
    try {
      const r0 = app.findRecordsByFilter('casafruti_custo', 'codemp = 7', '-data_ref', 1, 0)
      if (r0 && r0.length) ant = r0[0].getString('data_ref')
    } catch (_) {}

    let http = 0
    let corpo = ''
    try {
      const r = $http.send({
        url:
          base + '/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=7&dias=400&orcamento=55',
        method: 'GET',
        headers: { Authorization: tk },
        timeout: 290,
      })
      http = r.statusCode
      const j = r.json || {}
      corpo = JSON.stringify({
        ok: j.ok,
        empresa: j.empresa,
        gravados: j.gravados || j.linhas_gravadas || j.total || null,
        erro: j.erro || null,
      })
    } catch (e) {
      corpo = 'erro ' + String(e).slice(0, 80)
    }

    let dep = ''
    try {
      const r2 = app.findRecordsByFilter('casafruti_custo', 'codemp = 7', '-data_ref', 1, 0)
      if (r2 && r2.length) dep = r2[0].getString('data_ref')
    } catch (_) {}

    throw new Error(
      'C7::' + JSON.stringify({ antes: ant, http: http, retorno: corpo, depois: dep }),
    )
  },
  function (app) {},
)
