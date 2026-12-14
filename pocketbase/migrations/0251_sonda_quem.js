/// <reference path="../pb_data/types.d.ts" />
/** SONDA — grupo real do lvenanciol vs os outros. Temporária. */
migrate(
  function (app) {
    const out = { grupos: [], usuarios: [] }

    let pgG = 0
    while (pgG < 5) {
      let lg = []
      try {
        lg = app.findRecordsByFilter('grupos_permissao', '', 'nome', 100, pgG * 100)
      } catch (eG) {
        out.grupos = [{ erro: String(eG).slice(0, 70) }]
        break
      }
      if (!lg || !lg.length) break
      for (const g of lg) {
        out.grupos.push({ id: String(g.id).slice(-6), nome: String(g.getString('nome')) })
      }
      if (lg.length < 100) break
      pgG++
    }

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
        let gid = ''
        try {
          gid = String(u.getString('grupo_id') || '')
        } catch (_) {}
        let gNome = ''
        if (gid) {
          try {
            const g = app.findRecordById('grupos_permissao', gid)
            gNome = String(g.getString('nome'))
          } catch (_) {}
        }
        out.usuarios.push({
          email: String(u.getString('email')),
          grupo: gNome || gid.slice(-6),
        })
      }
      if (lote.length < 200) break
      pg++
    }

    throw new Error('QUEM_ADMIN::' + JSON.stringify(out))
  },
  function (app) {},
)
