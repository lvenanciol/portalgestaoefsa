/**
 * SONDA TEMPORARIA - estado real das cargas: custo (frescor) e estoque (volume).
 */
routerAdd(
  'GET',
  '/backend/v1/zz-estado',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {}
    /* 1) ponteiro e marca do cron de custo */
    try {
      const p = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_custo_ponteiro',
      })
      out.custo_ponteiro = p ? String(p.getString('payload') || '') : 'sem ponteiro'
    } catch (_) {}
    /* 2) frescor: custo por loja nos ultimos 3 dias */
    out.frescor = []
    for (const emp of [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]) {
      let ult = ''
      try {
        const rs = $app.findRecordsByFilter('casafruti_custo', 'codemp = ' + emp, '-data_ref', 1, 0)
        if (rs && rs.length) ult = String(rs[0].getString('data_ref') || '').slice(0, 10)
      } catch (_) {}
      out.frescor.push({ emp: emp, ultima: ult })
    }
    /* 3) volume das colecoes pesadas */
    out.volumes = {}
    for (const col of ['casafruti_custo', 'estoque_periodo', 'casafruti_estoque_hist']) {
      try {
        const r = $app.findRecordsByFilter(col, 'id != ""', 'id', 1, 0)
        out.volumes[col] = 'ok'
      } catch (err) {
        out.volumes[col] = String(err).slice(0, 80)
      }
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
