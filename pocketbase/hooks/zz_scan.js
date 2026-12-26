/**
 * SONDA TEMPORARIA - scan com conversao de bytes para texto.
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
    /* bytes -> texto: $os.readFile devolve ARRAY de numeros, nao string */
    const txt = function (raw) {
      try {
        if (typeof raw === 'string') return raw
        const arr = Array.isArray(raw) ? raw : raw ? Array.from(raw) : []
        let s = ''
        for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i])
        /* acentos: reinterpreta os bytes como UTF-8 */
        try {
          return decodeURIComponent(escape(s))
        } catch (_) {
          return s
        }
      } catch (_) {
        return ''
      }
    }
    const crons = []
    const rotas = []
    let lidos = 0
    for (const ent of nomes || []) {
      const nm = String(ent.name ? ent.name() : ent)
      if (nm.indexOf('.pb.src.js') < 0) continue
      let s = ''
      try {
        s = txt($os.readFile(base + '/' + nm))
      } catch (_) {
        continue
      }
      if (!s) continue
      lidos++
      const arq = nm.replace('.pb.src.js', '')
      /* CRONS */
      let pos = 0
      while (true) {
        const i = s.indexOf('cronAdd', pos)
        if (i < 0) break
        pos = i + 7
        const trecho = s.slice(i, Math.min(i + 300, s.length)).replace(/\s+/g, ' ')
        crons.push({ arquivo: arq, trecho: trecho.slice(0, 220) })
      }
      /* ROTAS com estoque ou custo */
      let p2 = 0
      while (true) {
        const i = s.indexOf('routerAdd', p2)
        if (i < 0) break
        p2 = i + 9
        const trecho = s.slice(i, Math.min(i + 500, s.length))
        const low = trecho.toLowerCase()
        if (low.indexOf('estoque') >= 0 || low.indexOf('custo') >= 0) {
          rotas.push({ arquivo: arq, trecho: trecho.replace(/\s+/g, ' ').slice(0, 260) })
        }
      }
    }
    return e.json(200, {
      ok: true,
      lidos: lidos,
      crons_total: crons.length,
      crons: crons,
      rotas_total: rotas.length,
      rotas: rotas,
    })
  },
  $apis.requireAuth(),
)
