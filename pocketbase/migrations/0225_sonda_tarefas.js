/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA TEMPORÁRIA — STATUS (a): TAREFAS DOS ÚLTIMOS 2 DIAS (14/12/2026)
 * =====================================================================
 * Lê `tarefas` e devolve o retrato no erro da migration. Não altera nada.
 * APAGAR DEPOIS DE LER.
 */
migrate(
  function (app) {
    const out = { recentes: [], pendentes: [], total: 0, porStatus: {} }

    try {
      const todas = app.findRecordsByFilter('tarefas', '', '-updated', 400, 0)
      out.total = todas.length
      const corte = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()

      for (const t of todas) {
        const st = String(t.getString('status') || '')
        out.porStatus[st] = (out.porStatus[st] || 0) + 1

        const upd = String(t.getString('updated') || '')
        const ab = String(t.getString('aberto_em') || '')
        const ref = upd || ab
        const recente = ref && ref >= corte

        if (recente) {
          out.recentes.push({
            titulo: String(t.getString('titulo') || '').slice(0, 70),
            status: st,
            prazo: String(t.getString('prazo') || '').slice(0, 10),
            atualizado: upd.slice(0, 16),
          })
        }
        if (st !== 'concluida' && st !== 'concluído' && st !== 'cancelada' && st !== 'Cancelada') {
          if (out.pendentes.length < 25) {
            out.pendentes.push({
              titulo: String(t.getString('titulo') || '').slice(0, 70),
              status: st,
              prazo: String(t.getString('prazo') || '').slice(0, 10),
            })
          }
        }
      }
    } catch (e) {
      out.erro = String(e).slice(0, 120)
    }

    throw new Error('SONDA_TAREFAS::' + JSON.stringify(out))
  },
  function (app) {},
)
