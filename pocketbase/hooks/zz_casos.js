/**
 * SONDA TEMPORARIA - estado real dos 5 casos sem parceiro.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-casos',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const alvo = [
      [12, 17861],
      [8, 17923],
      [12, 18101],
      [8, 18450],
      [11, 14607],
      [12, 15076],
      [3, 17861],
    ]
    const out = []
    for (const par of alvo) {
      const emp = par[0]
      const cp = par[1]
      let rs = []
      try {
        rs = $app.findRecordsByFilter(
          'casafruti_entrada_nf',
          "periodo = '202612' && codemp = " + emp + ' && codprod = ' + cp,
          'data_ref',
          40,
          0,
        )
      } catch (err) {
        out.push({ emp: emp, cp: cp, erro: String(err).slice(0, 90) })
        continue
      }
      const linhas = []
      for (const r of rs || []) {
        linhas.push({
          d: r.getString('data_ref'),
          q: r.getFloat('qtd'),
          v: r.getFloat('vlrtot'),
          n: r.getInt('nunotas'),
          cp2: r.getInt('codparc'),
          np: String(r.getString('nomeparc') || '').slice(0, 40),
          ch: String(r.getString('chavenf') || ''),
          top: r.getInt('codtipoper'),
          tn: String(r.getString('tiponf') || ''),
        })
      }
      out.push({ emp: emp, cp: cp, n: linhas.length, linhas: linhas })
    }
    return e.json(200, { ok: true, casos: out })
  },
  $apis.requireAuth(),
)
