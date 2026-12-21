/// <reference path="../pb_data/types.d.ts" />
// LEITOR TEMPORARIO — 21/12/2026. Apagado apos dividir o hook.
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })

  const acao = String(e.request.url.query().get('acao') || 'ler')
  if (acao === 'onde') {
    const saida = {}
    try {
      saida.cwd = String($os.getwd())
    } catch (err) {
      saida.cwd = 'erro'
    }
    const dir = String(e.request.url.query().get('dir') || '.')
    try {
      const lista = $os.readDir(dir)
      const nomes = []
      for (const f of lista) {
        let n = ''
        try {
          n = String(f.name ? f.name() : f)
        } catch (_) {
          n = String(f)
        }
        nomes.push(n)
      }
      saida.itens = nomes
    } catch (err2) {
      saida.erro = String(err2).slice(0, 200)
    }
    return e.json(200, saida)
  }

  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0) return e.json(400, { erro: 'path invalido' })
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = Math.min(
    120000,
    parseInt(String(e.request.url.query().get('len') || '60000'), 10) || 60000,
  )

  let txt = ''
  try {
    const bruto = $os.readFile(rel)
    txt = typeof bruto === 'string' ? bruto : String(bruto)
  } catch (err) {
    return e.json(500, { erro: 'readFile ' + rel + ': ' + String(err).slice(0, 160) })
  }
  const total = txt.length
  const fatia = txt.slice(off, off + len)
  return e.json(200, {
    total: total,
    off: off,
    len: fatia.length,
    proximo: off + fatia.length < total ? off + fatia.length : null,
    txt: fatia,
  })
})
