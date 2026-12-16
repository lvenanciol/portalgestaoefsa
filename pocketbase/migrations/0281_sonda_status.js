/// <reference path="../pb_data/types.d.ts" />
/** SONDA STATUS — tarefas e notificações dos últimos dias. Só leitura. */
migrate(
  function (app) {
    const out = {}
    const agora = new Date()
    const msDia = 86400000
    const iso = function (d) {
      return d.toISOString().substr(0, 19).replace('T', ' ')
    }
    const d2 = iso(new Date(agora.getTime() - 2 * msDia))
    const d5 = iso(new Date(agora.getTime() - 5 * msDia))

    /* TAREFAS */
    try {
      const t2 = app.findRecordsByFilter('tarefas', "updated >= '" + d2 + "'", '-updated', 60, 0)
      out.tarefas_2d = {
        n: t2.length,
        itens: t2.slice(0, 30).map(function (t) {
          return {
            titulo: String(t.getString('titulo') || '').slice(0, 34),
            status: t.getString('status'),
            prazo: String(t.getString('prazo') || '').slice(0, 10),
            upd: String(t.getString('updated') || '').slice(0, 16),
          }
        }),
      }
    } catch (e) {
      out.tarefas_2d = 'erro ' + String(e).slice(0, 60)
    }

    try {
      const atras = app.findRecordsByFilter(
        'tarefas',
        "status != 'concluida' && status != 'cancelada' && prazo != '' && prazo < '" +
          iso(agora) +
          "'",
        'prazo',
        40,
        0,
      )
      out.tarefas_atrasadas = {
        n: atras.length,
        itens: atras.slice(0, 12).map(function (t) {
          return {
            titulo: String(t.getString('titulo') || '').slice(0, 30),
            prazo: String(t.getString('prazo') || '').slice(0, 10),
            resp: String(t.getString('responsavel') || '').slice(0, 16),
          }
        }),
      }
    } catch (e) {
      out.tarefas_atrasadas = 'erro ' + String(e).slice(0, 60)
    }

    /* NOTIFICAÇÕES */
    const cols = ['notificacoes', 'notificacao', 'emails_fila', 'alertas']
    out.contagens = {}
    for (const c of cols) {
      try {
        const n = app.countRecords(c)
        out.contagens[c] = n
      } catch (_) {}
    }

    try {
      const nf = app.findRecordsByFilter(
        'notificacoes',
        "created >= '" + d5 + "'",
        '-created',
        60,
        0,
      )
      out.notif_5d = {
        n: nf.length,
        itens: nf.slice(0, 25).map(function (r) {
          return {
            t: String(r.getString('titulo') || r.getString('mensagem') || '').slice(0, 32),
            cr: String(r.getString('created') || '').slice(0, 16),
            lido: r.getBool('lida') || r.getBool('lido'),
          }
        }),
      }
    } catch (e) {
      out.notif_5d = 'erro ' + String(e).slice(0, 60)
    }

    /* FILA DE E-MAIL */
    try {
      const ef = app.findRecordsByFilter('emails_fila', '', '-created', 40, 0)
      out.emails_fila = {
        n: ef.length,
        ultimos: ef.slice(0, 12).map(function (r) {
          return {
            status: r.getString('status'),
            cr: String(r.getString('created') || '').slice(0, 16),
            para: String(r.getString('para') || r.getString('destinatario') || '').slice(0, 22),
          }
        }),
      }
    } catch (e) {
      out.emails_fila = 'erro ' + String(e).slice(0, 60)
    }

    /* CRONS registrados em sankhya_cache */
    try {
      const cr = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'aviso' || chave ~ 'ponteiro' || chave ~ 'ultimo'",
        '-updated',
        20,
        0,
      )
      out.marcas = cr.map(function (r) {
        return {
          chave: String(r.getString('chave') || '').slice(0, 28),
          upd: String(r.getString('updated') || '').slice(0, 16),
        }
      })
    } catch (e) {
      out.marcas = 'erro ' + String(e).slice(0, 50)
    }

    throw new Error('STATUS::' + JSON.stringify(out))
  },
  function (app) {},
)
