/**
 * SONDA TEMPORARIA - testa parceiroReduzido com os nomes reais.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-nomes',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    /* abreviados oficiais (mesma fonte das telas) */
    const abre = {}
    try {
      const rs = $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
        'codigo',
        200,
        0,
      )
      for (const r of rs || []) abre[r.getInt('codigo')] = String(r.getString('abreviado') || '')
    } catch (err) {
      return e.json(500, { erro: String(err).slice(0, 120) })
    }
    const nomeLojaMail = function (ce) {
      const a = abre[Number(ce)]
      if (a) return a
      return 'LOJA ' + ce
    }
    const parceiroReduzido = function (nome) {
      const s = String(nome || '').trim()
      if (!s) return ''
      if (s.indexOf('CASAFRUTI') >= 0) {
        const m = s.match(/^\s*(\d{1,3})\s*-\s*(.+?)\s*-\s*CASAFRUTI/i)
        if (m) {
          const ce = Number(m[1])
          const oficial = nomeLojaMail(ce)
          if (oficial && String(oficial).toUpperCase().indexOf('LOJA ') !== 0) return oficial
          return String(m[2]).trim().toUpperCase()
        }
      }
      if (s.length <= 22) return s
      const corte = s.slice(0, 22)
      const esp = corte.lastIndexOf(' ')
      return (esp > 10 ? corte.slice(0, esp) : corte).trim()
    }
    /* os nomes reais do alerta */
    const nomes = [
      '011 - CD RIO - CASAFRUTI DAS AMERICAS S/A',
      '012 - ICARAÍ - CASAFRUTI DAS AMERICAS S/A',
      '003 - BARRA DNA - CASAFRUTI DAS AMERICAS S/A',
      '008 - RIO 2 -CASAFRUTI DAS AMERICAS S/A',
      'MAZZI DISTRIBUIDORA LTDA',
      'EMPORIO DO SOL ATACADISTA LTDA',
      'SELLPACK DISTRIBUIDORA LTDA',
      'VIDAVEG',
      'EXTRAFRUTI - CD AREINHA',
    ]
    const out = []
    for (const n of nomes) out.push({ de: n, para: parceiroReduzido(n) })
    return e.json(200, { ok: true, abreviados: abre, nomes: out })
  },
  $apis.requireAuth(),
)
