/**
 * SONDA TEMPORARIA - roda a carga de custo das 3 lojas atrasadas e mede.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-run',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const emps = String(q.emps || '3,8,9')
      .split(',')
      .map(function (x) {
        return parseInt(x, 10)
      })
      .filter(function (x) {
        return x > 0
      })
    const pbUrl =
      String($secrets.get('PGE_INTERNAL_URL') || '') ||
      'https://portal-de-gestao-executivo-b4d94.shrd01.internal.goskip.dev'
    const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const out = []
    for (const emp of emps) {
      const t0 = Date.now()
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=' +
            emp +
            '&dias=45&orcamento=55',
          method: 'GET',
          headers: { Authorization: pbTok },
          timeout: 120,
        })
        const d = r.json || {}
        out.push({
          emp: emp,
          status: r.statusCode,
          ms: Date.now() - t0,
          lidas: d.lidas,
          gravadas: d.gravadas,
          erro: d.erro || null,
        })
      } catch (err) {
        out.push({ emp: emp, erro: String(err).slice(0, 160), ms: Date.now() - t0 })
      }
    }
    return e.json(200, { ok: true, rodadas: out })
  },
  $apis.requireAuth(),
)
