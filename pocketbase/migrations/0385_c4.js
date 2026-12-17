/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DO c4 — roda a rota sem-custo-resumo e confere FRUTAS.
 * Antes: qtd_sem_custo contava LINHA (produto x loja). Depois: produto
 * distinto. O valor tem que bater com 5.
 */
migrate(
  function (app) {
    let u = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        u = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    let http = 0
    try {
      const r = $http.send({
        url: u + '/backend/v1/casafruti/sem-custo-resumo?periodo=202611&recarregar=1',
        method: 'GET',
        headers: { Authorization: tk },
        timeout: 280,
      })
      http = r.statusCode
    } catch (_) {
      http = -1
    }
    /* le o que ficou gravado para FRUTAS (codgrupo 10100) e 10000 (HORTIFRUTI) */
    const out = { http: http, linhas: [] }
    for (const cod of [10100, 10000]) {
      for (const niv of ['filho', 'pai']) {
        try {
          const r = app.findFirstRecordByFilter(
            'casafruti_sem_custo_resumo',
            "periodo = '202611' && nivel = '" + niv + "' && codgrupo = " + cod,
          )
          out.linhas.push({
            cod: cod,
            nivel: niv,
            qtd_sem_custo: r.getFloat('qtd_sem_custo'),
            fat_sem_custo: Math.round((r.getFloat('fat_sem_custo') || 0) * 100) / 100,
          })
        } catch (_) {}
      }
    }
    throw new Error('C4::' + JSON.stringify(out))
  },
  function (app) {},
)
