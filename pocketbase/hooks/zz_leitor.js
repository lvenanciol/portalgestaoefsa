/// <reference path="../pb_data/types.d.ts" />
// LEITOR TEMPORARIO — 21/12/2026. Apagado apos dividir o hook.
// Devolve os BYTES em base64 para eu decodificar do lado de fora.
routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  let ok = false
  try {
    if (e.auth) ok = true
  } catch (_) {}
  if (!ok) return e.json(403, { erro: 'nao autorizado' })

  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0) return e.json(400, { erro: 'path invalido' })
  const off = parseInt(String(e.request.url.query().get('off') || '0'), 10) || 0
  const len = Math.min(
    200000,
    parseInt(String(e.request.url.query().get('len') || '150000'), 10) || 150000,
  )

  let bruto = null
  try {
    bruto = $os.readFile(rel)
  } catch (err) {
    return e.json(500, { erro: 'readFile: ' + String(err).slice(0, 160) })
  }

  /* Normaliza para um array de numeros, seja qual for o tipo devolvido. */
  let bytes = []
  try {
    if (typeof bruto === 'string') {
      /* se ja' veio texto, devolvo direto */
      const total0 = bruto.length
      const f0 = bruto.slice(off, off + len)
      return e.json(200, {
        total: total0,
        off: off,
        len: f0.length,
        texto: true,
        proximo: off + f0.length < total0 ? off + f0.length : null,
        txt: f0,
      })
    }
    bytes = bruto
  } catch (_) {}

  const total = bytes.length
  const fatia = []
  const fim = Math.min(total, off + len)
  for (let i = off; i < fim; i++) fatia.push(Number(bytes[i]) & 255)

  return e.json(200, {
    total: total,
    off: off,
    len: fatia.length,
    proximo: fim < total ? fim : null,
    bytes: fatia,
  })
})
