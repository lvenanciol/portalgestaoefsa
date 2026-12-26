/**
 * SONDA TEMPORARIA - cobertura real do custo: quantas lojas estao frescas?
 * A notificacao diz "CMV fica desatualizado". Mede.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-frescor',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const hoje = new Date()
    const out = []
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
      let ult = ''
      let n3 = 0
      try {
        const rs = $app.findRecordsByFilter('casafruti_custo', 'codemp = ' + emp, '-data_ref', 1, 0)
        if (rs && rs.length) ult = String(rs[0].getString('data_ref') || '').slice(0, 10)
      } catch (_) {}
      /* quantas linhas com data >= hoje-3 */
      try {
        const lim = new Date(hoje.getTime() - 3 * 86400000).toISOString().slice(0, 10)
        const r2 = $app.findRecordsByFilter(
          'casafruti_custo',
          'codemp = ' + emp + " && data_ref >= '" + lim + "'",
          'id',
          1,
          0,
        )
        n3 = (r2 || []).length
      } catch (_) {}
      const dias = ult
        ? Math.round(
            (Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate()) -
              Date.UTC(+ult.slice(0, 4), +ult.slice(5, 7) - 1, +ult.slice(8, 10))) /
              86400000,
          )
        : -1
      out.push({ emp: emp, ultima: ult, dias_atras: dias, tem_3dias: n3 > 0 })
    }
    return e.json(200, { ok: true, frescor: out })
  },
  $apis.requireAuth(),
)
