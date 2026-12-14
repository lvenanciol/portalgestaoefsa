/// <reference path="../pb_data/types.d.ts" />
/** SONDA — como o Admin é representado em `users`. Temporária. */
migrate(
  function (app) {
    const out = { campos_users: [], admins: [], total_usuarios: 0 }

    try {
      const c = app.findCollectionByNameOrId('users')
      out.campos_users = c.fields.map(function (f) {
        return f.name + ':' + f.type
      })
    } catch (_) {}

    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('users', '', 'email', 200, pg * 200)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const u of lote) {
        out.total_usuarios++
        const email = String(u.getString('email'))
        /* procura qualquer campo que contenha "admin" no valor */
        const linha = { email: email, ativo: u.get('ativo') }
        let achouAdmin = false
        try {
          const c = app.findCollectionByNameOrId('users')
          for (const f of c.fields) {
            const nome = f.name
            if (nome === 'email' || nome === 'password' || nome === 'tokenKey') continue
            let v = null
            try {
              v = u.get(nome)
            } catch (_) {}
            if (v === null || v === undefined) continue
            const s = JSON.stringify(v)
            if (s && s.toLowerCase().indexOf('admin') >= 0) {
              linha[nome] = v
              achouAdmin = true
            }
          }
        } catch (_) {}
        if (achouAdmin) out.admins.push(linha)
      }
      if (lote.length < 200) break
      pg++
    }

    throw new Error('USERS::' + JSON.stringify(out))
  },
  function (app) {},
)
