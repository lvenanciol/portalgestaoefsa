routerAdd('GET', '/backend/v1/zz_limpar', (e) => {
  if (!e.hasSuperuserAuth && !e.hasSuperuserAuth()) return e.unauthorizedError('superuser')
  try {
    const r = $app.findRecordById('loja_abreviado', '5h8sq0pd5pyw5a4')
    $app.delete(r)
    return e.json(200, { ok: true, apagado: '5h8sq0pd5pyw5a4' })
  } catch (err) {
    return e.json(200, { ok: false, erro: String(err).slice(0, 150) })
  }
})
