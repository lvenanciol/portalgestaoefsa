/// <reference path="../pb_data/types.d.ts" />
/**
 * TAREFA STATUS (a) e (b) — SO LEITURA.
 * (a) tarefas dos ultimos 2 dias
 * (b) notificacoes/alertas dos ultimos 5 dias
 */
migrate(
  function (app) {
    const out = { tarefas_2d: [], notif_5d: [], crons: [] }
    const corte2 = new Date(Date.now() - 2 * 86400000).toISOString().replace('T', ' ')
    const corte5 = new Date(Date.now() - 5 * 86400000).toISOString().replace('T', ' ')

    try {
      /* tarefas criadas/atualizadas nos ultimos 2 dias */
      const ts = app.findRecordsByFilter('tarefas', 'updated >= {:c}', '-updated', 40, 0, {
        c: corte2,
      })
      for (const t of ts || []) {
        out.tarefas_2d.push({
          titulo: String(t.getString('titulo')).slice(0, 34),
          status: t.getString('status'),
          kanban: t.getString('status_kanban'),
          resp: String(t.getString('responsavel')).slice(0, 18),
          upd: String(t.getString('updated')).slice(5, 16),
        })
      }
    } catch (e) {
      out.erro_t = String(e).slice(0, 80)
    }

    try {
      /* alertas gravados em sankhya_cache (o padrao dos vigias) */
      const rs = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'aviso' || chave ~ 'vigia' || chave ~ 'alerta'",
        '-updated',
        30,
        0,
      )
      for (const r of rs || []) {
        const u = String(r.getString('updated'))
        if (u >= corte5) {
          out.notif_5d.push({
            chave: String(r.getString('chave')).slice(0, 34),
            upd: u.slice(5, 16),
          })
        }
      }
    } catch (e) {
      out.erro_n = String(e).slice(0, 80)
    }

    try {
      /* fila de e-mail: enviados nos ultimos 5 dias */
      const em = app.findRecordsByFilter(
        'emails_fila',
        "status = 'enviado' && enviado_em >= {:c}",
        '-enviado_em',
        40,
        0,
        { c: corte5 },
      )
      out.emails_5d = (em || []).length
      for (const e of (em || []).slice(0, 5)) {
        out.crons.push({
          para: String(e.getString('para')).slice(0, 26),
          modelo: String(e.getString('modelo')).slice(0, 20),
          em: String(e.getString('enviado_em')).slice(5, 16),
        })
      }
    } catch (e) {
      out.erro_e = String(e).slice(0, 80)
    }

    throw new Error('ST::' + JSON.stringify(out))
  },
  function (app) {},
)
