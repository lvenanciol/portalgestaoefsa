/// <reference path="../pb_data/types.d.ts" />
/** SONDA TEMPORARIA — prova o novo limite da descricao. Remover. */
routerAdd('GET', '/backend/v1/zz/t', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const c = $app.findCollectionByNameOrId('tarefas')
  const f = c.fields.getByName('descricao')
  // testa gravar 5000 palavras
  const palavras = 'palavra '
  let txt = ''
  for (let i = 0; i < 5000; i++) txt += palavras
  txt = txt.slice(0, txt.length - 1)
  let gravou = 'nao tentado'
  let lenGravado = 0
  try {
    const col = c
    const rec = new Record(col)
    rec.set('titulo', 'TESTE LIMITE DESCRICAO (apagar)')
    rec.set('descricao', txt)
    $app.save(rec)
    gravou = 'ok'
    lenGravado = String(rec.getString('descricao')).length
    $app.delete(rec)
    gravou = 'ok (apagado depois)'
  } catch (er) {
    gravou = 'ERRO ' + String(er).slice(0, 160)
  }
  return e.string(
    200,
    'max=' +
      f.max +
      ' | 5000 palavras=' +
      txt.length +
      ' chars | gravar=' +
      gravou +
      ' | len_gravado=' +
      lenGravado,
  )
})
