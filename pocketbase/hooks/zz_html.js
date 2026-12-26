/**
 * SONDA TEMPORARIA - mostra o HTML do alerta para conferir zebra e espacos.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-html',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
    /* le a fila de e-mails: o ultimo enviado tem o html real */
    let reg = null
    try {
      const rs = $app.findRecordsByFilter(
        'emails_fila',
        "assunto ~ 'fora do padrão'",
        '-created',
        1,
        0,
      )
      if (rs && rs.length) reg = rs[0]
    } catch (_) {}
    if (!reg) return e.json(404, { ok: false, erro: 'sem registro na fila' })
    const html = String(reg.getString('corpo_html') || '')
    /* amostra: o cabecalho e as 6 primeiras linhas */
    const iCab = html.indexOf('E9967A')
    const iTab = html.indexOf('<tbody>')
    const out = {
      assunto: reg.getString('assunto'),
      criado: reg.getString('created'),
      tem_espaco_12px: html.indexOf('width:12px') > 0,
      tem_img_jpeg: html.indexOf('data:image/jpeg;base64,/9j/') > 0,
      cores_zebra: {},
      amostra_cabecalho: html.slice(Math.max(0, iCab - 60), iCab + 260),
      amostra_linhas: html.slice(iTab, iTab + 1400),
    }
    /* contar os dois fundos */
    const re = /background:(#[0-9A-Fa-f]{6})/g
    let m
    while ((m = re.exec(html)) !== null) {
      out.cores_zebra[m[1]] = (out.cores_zebra[m[1]] || 0) + 1
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
