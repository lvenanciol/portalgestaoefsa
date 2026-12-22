/// <reference path="../pb_data/types.d.ts" />
routerAdd('GET', '/backend/v1/zz/ag', (e) => {
  if (!e.auth) return e.unauthorizedError('x')
  const out = []
  for (const emp of [1, 3]) {
    try {
      const r = $app.findFirstRecordByFilter(
        'casafruti_estoque_agregado',
        "periodo = '202611' && codemp = " + emp + " && tipo_estoque = 'inventario'",
      )
      if (r)
        out.push({
          emp: emp,
          data: r.getString('data_ref'),
          itens: r.getInt('itens'),
          valor: r.getFloat('valor'),
          tipo: r.getString('tipo_estoque'),
        })
      else out.push({ emp: emp, achou: false })
    } catch (err) {
      out.push({ emp: emp, erro: String(err).slice(0, 80) })
    }
  }
  return e.json(200, { linhas: out })
})
