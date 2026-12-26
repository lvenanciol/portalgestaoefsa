/**
 * SONDA TEMPORARIA - o que qualifica cada um dos 30 e qual qtd exibir.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-q',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const per = '202612'
    /* todas as entradas do periodo, por par */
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
        const k = r.getInt('codemp') + '|' + r.getInt('codprod')
        if (!ent[k]) ent[k] = []
        ent[k].push({
          dt: String(r.getString('data_ref') || '').slice(0, 10),
          qtd: Number(r.getFloat('qtd')) || 0,
          top: r.getInt('codtipoper'),
          tm: String(r.getString('tipomov') || ''),
        })
      }
      if (lote.length < 1000) break
      pg++
    }
    /* os saltos */
    let saltos = []
    try {
      const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_saltos_custo_' + per,
      })
      if (rec) saltos = JSON.parse(String(rec.getString('payload') || '[]'))
    } catch (_) {}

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
      const lista = ent[k] || []
      const dtc = String(s.data_ref).slice(0, 10)
      const perto = lista
        .filter(function (x) {
          const dd = dias(x.dt, dtc)
          return dd >= 0 && dd <= 3
        })
        .sort(function (a, b) {
          return a.dt < b.dt ? -1 : 1
        })
      const ult = perto.length ? perto[perto.length - 1] : null
      out.push({
        cp: s.codprod,
        emp: s.codemp,
        dt: dtc,
        qtd_hoje: s.qtd_exibir,
        origem_hoje: s.qtd_origem,
        entrada: ult,
        candidatas: perto,
        total_par: lista.length,
      })
    }
    return e.json(200, { ok: true, pares: Object.keys(ent).length, itens: out })
  },
  $apis.requireAuth(),
)
