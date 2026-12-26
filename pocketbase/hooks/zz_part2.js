/**
 * SONDA TEMPORARIA - qual entrada qualifica cada um dos 21 e qual o parceiro.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-part2',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const per = '202612'
    /* os saltos */
    let saltos = []
    try {
      const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_saltos_custo_' + per,
      })
      if (rec) saltos = JSON.parse(String(rec.getString('payload') || '[]'))
    } catch (_) {}
    /* as entradas com parceiro e nota */
    const ent = {}
    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_entrada_nf',
          "periodo = '" + per + "'",
          'codemp,codprod,data_ref',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        if (String(r.getString('tiponf') || 'S') === 'N') continue
        const k = r.getInt('codemp') + '|' + r.getInt('codprod')
        if (!ent[k]) ent[k] = []
        ent[k].push({
          dt: String(r.getString('data_ref') || '').slice(0, 10),
          qtd: Number(r.getFloat('qtd')) || 0,
          top: r.getInt('codtipoper'),
        })
      }
      if (lote.length < 1000) break
      pg++
    }
    const dias = function (de, ate) {
      const a = de.split('-')
      const b = ate.split('-')
      return Math.round(
        (Date.UTC(+b[0], +b[1] - 1, +b[2]) - Date.UTC(+a[0], +a[1] - 1, +a[2])) / 86400000,
      )
    }
    const out = []
    for (const s of saltos) {
      const k = s.codemp + '|' + s.codprod
      const dtc = String(s.data_ref).slice(0, 10)
      const lista = (ent[k] || []).filter(function (x) {
        const dd = dias(x.dt, dtc)
        return dd >= 0 && dd <= 3
      })
      lista.sort(function (a, b) {
        return a.dt < b.dt ? -1 : 1
      })
      const ult = lista.length ? lista[lista.length - 1] : null
      out.push({
        cp: s.codprod,
        emp: s.codemp,
        dt: dtc,
        qtd: s.qtd_exibir,
        top: ult ? ult.top : 0,
        dtEnt: ult ? ult.dt : '',
      })
    }
    return e.json(200, { ok: true, casos: out })
  },
  $apis.requireAuth(),
)
