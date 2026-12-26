/**
 * SONDA TEMPORARIA - mapeia hooks: crons registrados e rotas de carga de estoque.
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
    let amostraNomes = []
    for (const ent of nomes || []) {
      if (amostraNomes.length < 12) amostraNomes.push(String(ent.name ? ent.name() : ent))
    }
    const crons = []
    const estoqueRotas = []
    const arquivos = []
    for (const ent of nomes || []) {
      const nm = String(ent.name ? ent.name() : ent)
      if (nm.indexOf('.pb.src.js') < 0) continue
      arquivos.push(nm)
    }
    /* le cada hook e procura cronAdd e rotas de estoque */
    let lidos = 0
    for (const nm of arquivos) {
      let txt = ''
      try {
        txt = String($os.readFile(base + '/' + nm))
      } catch (_) {
        continue
      }
      lidos++
      /* crons */
      const reC = /cronAdd\s*\(/g
      let m
      while ((m = reC.exec(txt)) !== null) {
        crons.push({ arquivo: nm, nome: m[2], agenda: m[4] })
      }
      /* rotas de estoque: guarda o path e se exige admin */
      const reR = /routerAdd\s*\(\s*['"](GET|POST)['"]\s*,\s*['"]([^'"]*estoque[^'"]*)['"]\s*,/gi
      while ((m = reR.exec(txt)) !== null) {
        const ini = m.index
        const trecho = txt.slice(ini, ini + 900)
        estoqueRotas.push({
          arquivo: nm,
          metodo: m[1],
          rota: m[2],
          exigeAdmin: trecho.indexOf('requireAdmin') >= 0,
          exigeAuth: trecho.indexOf('requireAuth') >= 0,
          temForcar: trecho.indexOf('forcar') >= 0,
        })
      }
    }
    return e.json(200, {
      ok: true,
      arquivos: arquivos.length,
      lidos: lidos,
      amostra_nomes: amostraNomes,
      amostra_arquivos: arquivos.slice(0, 10),
      crons: crons,
      estoque_rotas: estoqueRotas,
    })
  },
  $apis.requireAuth(),
)
