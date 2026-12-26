/**
 * SONDA TEMPORARIA - scan textual: cronAdd e rotas de estoque.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-scan',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const base = '/data/portal-de-gestao-executivo-b4d94/pb_hooks'
    let nomes = []
    try {
      nomes = $os.readDir(base)
    } catch (err) {
      return e.json(500, { erro: String(err).slice(0, 160) })
    }
    const crons = []
    const rotas = []
    for (const ent of nomes || []) {
      const nm = String(ent.name ? ent.name() : ent)
      if (nm.indexOf('.pb.src.js') < 0) continue
      let txt = ''
      try {
        txt = String($os.readFile(base + '/' + nm))
      } catch (_) {
        continue
      }
      /* CRON: acha "cronAdd" e pega a linha inteira */
      let pos = 0
      while (true) {
        const i = txt.indexOf('cronAdd', pos)
        if (i < 0) break
        pos = i + 7
        const fim = txt.indexOf('\n', i)
        /* a chamada pode ter quebra de linha: pega 260 chars */
        const trecho = txt.slice(i, Math.min(i + 260, txt.length))
        crons.push({ arquivo: nm.replace('.pb.src.js', ''), trecho: trecho.slice(0, 200) })
      }
      /* ROTAS: procura "routerAdd" seguido de 'estoque' nos 400 chars seguintes */
      let p2 = 0
      while (true) {
        const i = txt.indexOf('routerAdd', p2)
        if (i < 0) break
        p2 = i + 9
        const trecho = txt.slice(i, Math.min(i + 400, txt.length))
        const low = trecho.toLowerCase()
        if (low.indexOf('estoque') >= 0 || low.indexOf('custo') >= 0) {
          rotas.push({
            arquivo: nm.replace('.pb.src.js', ''),
            trecho: trecho.replace(/\s+/g, ' ').slice(0, 230),
          })
        }
      }
    }
    return e.json(200, {
      ok: true,
      crons: crons.slice(0, 60),
      crons_total: crons.length,
      rotas: rotas.slice(0, 50),
      rotas_total: rotas.length,
    })
  },
  $apis.requireAuth(),
)
