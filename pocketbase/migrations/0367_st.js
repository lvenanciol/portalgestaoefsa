/// <reference path="../pb_data/types.d.ts" />
/**
 * TAREFA STATUS b — as notificacoes/alertas programados funcionaram nos
 * ultimos 5 dias? Le os registros de alerta gravados em sankhya_cache.
 */
migrate(
  function (app) {
    const agora = new Date()
    const d5 = new Date(agora.getTime() - 5 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const out = { alertas: [], total_cache: 0 }
    try {
      out.total_cache = app.countRecords('sankhya_cache')
    } catch (_) {}
    try {
      const r = app.findRecordsByFilter(
        'sankhya_cache',
        'chave ~ "aviso" || chave ~ "alerta" || chave ~ "vigia"',
        '-gerado_em',
        40,
        0,
      )
      for (const rec of r || []) {
        out.alertas.push({
          chave: String(rec.getString('chave')),
          gerado: String(rec.getString('gerado_em') || '').slice(0, 19),
        })
      }
    } catch (e) {
      out.erro = String(e).slice(0, 70)
    }
    /* crons: quais existem e quando rodaram por ultimo (pelas chaves) */
    try {
      const marcas = app.findRecordsByFilter(
        'sankhya_cache',
        'chave ~ "cfat_custo_ponteiro" || chave ~ "cfat_backfill" || chave ~ "des_prog"',
        '-gerado_em',
        10,
        0,
      )
      out.marcas = (marcas || []).map(function (r) {
        return {
          c: String(r.getString('chave')),
          g: String(r.getString('gerado_em') || '').slice(0, 19),
        }
      })
    } catch (_) {}
    throw new Error('S::' + JSON.stringify(out))
  },
  function (app) {},
)
