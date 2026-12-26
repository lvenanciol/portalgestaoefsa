/**
 * SONDA TEMPORARIA - acha o gate global de rotas e o que cada rota de carga exige.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-gate',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const base = '/data/portal-de-gestao-executivo-b4d94/pb_hooks'
    const txt = function (raw) {
      try {
        if (typeof raw === 'string') return raw
        const arr = Array.isArray(raw) ? raw : raw ? Array.from(raw) : []
        let s = ''
        for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i])
        try {
          return decodeURIComponent(escape(s))
        } catch (_) {
          return s
        }
      } catch (_) {
        return ''
      }
    }
    let nomes = []
    try {
      nomes = $os.readDir(base)
    } catch (err) {
      return e.json(500, { erro: String(err).slice(0, 150) })
    }
    const comRouterUse = []
    for (const ent of nomes || []) {
      const nm = String(ent.name ? ent.name() : ent)
      if (nm.indexOf('.pb.src.js') < 0) continue
      let s = ''
      try {
        s = txt($os.readFile(base + '/' + nm))
      } catch (_) {
        continue
      }
      if (s.indexOf('routerUse') >= 0 || s.indexOf('onServe') >= 0) {
        const i = s.indexOf('routerUse') >= 0 ? s.indexOf('routerUse') : s.indexOf('onServe')
        comRouterUse.push({
          arq: nm.replace('.pb.src.js', ''),
          trecho: s.slice(i, Math.min(i + 1400, s.length)).replace(/\s+/g, ' '),
        })
      }
    }
    return e.json(200, { ok: true, hooks: comRouterUse })
  },
  $apis.requireAuth(),
)
