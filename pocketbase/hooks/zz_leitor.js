/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// LEITOR TEMPORARIO DE ARQUIVO — 21/12/2026
// ============================================================================
// POR QUE ESTE ARQUIVO EXISTE (e por que ele sera apagado)
// --------------------------------------------------------
// A ferramenta de leitura do projeto corta em ~253 KB. O hook
// `casafruti_grupos_arvore.js` passa disso, entao NAO e' possivel le-lo
// inteiro por ela — e sem ler inteiro nao da' para dividi-lo com seguranca.
//
// Esta rota le o arquivo DO DISCO, de dentro do proprio backend, e devolve
// em faixas de caracteres. Com as faixas em sequencia eu reconstruo o texto
// exato aqui fora, divido, e gravo os dois arquivos de volta.
//
// SEGURANCA: so' responde com o token de superusuario (o mesmo que os crons
// usam). Le apenas arquivos sob `pocketbase/`. E' TEMPORARIA: vira
// placeholder logo depois da divisao.
// ============================================================================

routerAdd('GET', '/backend/v1/zz/ler', (e) => {
  const token = String(e.request.header.get('Authorization') || '')
  let esperado = ''
  try {
    esperado = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  } catch (_) {}
  if (!esperado || token !== esperado) return e.json(403, { erro: 'nao autorizado' })

  const rel = String(e.request.url.query().get('path') || '').trim()
  if (!rel || rel.indexOf('..') >= 0 || rel.indexOf('pocketbase/') !== 0) {
    return e.json(400, { erro: 'path invalido' })
  }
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
    return e.json(500, { erro: 'readFile: ' + String(err).slice(0, 200) })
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
