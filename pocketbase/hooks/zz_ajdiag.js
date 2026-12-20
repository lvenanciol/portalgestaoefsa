/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const out = { total: 0, porStatus: {}, ultimos: [], janela: {} }
    try {
      const col = $app.findCollectionByNameOrId('emails_fila')
      out.campos = col.fields.map(function (f) {
        return f.name
      })
    } catch (err) {
      out.erroCol = String(err).slice(0, 140)
    }
    try {
      const todos = $app.findRecordsByFilter('emails_fila', '', '-created', 0, 0)
      out.total = (todos || []).length
      for (const r of todos || []) {
        const st = String(r.get('status') || 'sem')
        out.porStatus[st] = (out.porStatus[st] || 0) + 1
      }
      const rec = (todos || []).slice(0, 8)
      for (const r of rec) {
        out.ultimos.push({
          st: r.get('status'),
          criado: String(r.get('created')),
          env: String(r.get('enviado_em') || ''),
          dest: String(r.get('destinatario') || '').slice(0, 30),
          err: String(r.get('erro') || '').slice(0, 60),
        })
      }
    } catch (err) {
      out.erro = String(err).slice(0, 140)
    }
    const agora = new Date()
    out.janela.agora = agora.toISOString().replace('T', ' ')
    out.janela.corte24 = new Date(agora.getTime() - 86400000).toISOString().replace('T', ' ')
    out.janela.corte7d = new Date(agora.getTime() - 7 * 86400000).toISOString().replace('T', ' ')
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
