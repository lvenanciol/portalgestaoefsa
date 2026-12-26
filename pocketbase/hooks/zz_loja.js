/**
 * SONDA TEMPORARIA - estado da colecao loja_abreviado.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-loja',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = { campos: [], total: 0, registros: [], filtro_teste: null }
    try {
      const col = $app.findCollectionByNameOrId('loja_abreviado')
      const fs = col.fields || []
      for (let i = 0; i < fs.length; i++) out.campos.push(fs[i].name)
    } catch (err) {
      out.erro = String(err).slice(0, 140)
    }
    try {
      const todos = $app.findRecordsByFilter('loja_abreviado', '', '', 100, 0)
      out.total = (todos || []).length
      for (const r of todos || []) {
        out.registros.push({
          codigo: r.getInt('codigo'),
          abreviado: r.getString('abreviado'),
          empresa: r.getString('empresa'),
          bandeira: r.getString('bandeira'),
          loja: r.getString('loja'),
        })
      }
    } catch (err2) {
      out.erro2 = String(err2).slice(0, 140)
    }
    try {
      const f = $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
        'codigo',
        200,
        0,
      )
      out.filtro_teste = (f || []).length
    } catch (err3) {
      out.erro3 = String(err3).slice(0, 140)
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
