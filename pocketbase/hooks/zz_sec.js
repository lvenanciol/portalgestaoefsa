/**
 * SONDA TEMPORARIA - o cron de custo tem as credenciais que precisa?
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sec',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {}
    for (const k of [
      'PGE_INTERNAL_URL',
      'PB_SUPERUSER_TOKEN',
      'PGE_EDGE_URL',
      'PGE_PROXY_SECRET',
    ]) {
      let v = ''
      try {
        v = String($secrets.get(k) || '')
      } catch (_) {}
      out[k] = v ? 'presente (' + v.length + ' chars)' : 'AUSENTE'
    }
    /* host que o cron resolve */
    try {
      const st = $app.settings()
      const host = String(st.meta && st.meta.appURL ? st.meta.appURL : '')
      out.appURL = host
    } catch (_) {}
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
