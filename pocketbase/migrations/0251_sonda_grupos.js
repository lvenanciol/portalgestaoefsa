/// <reference path="../pb_data/types.d.ts" />
/** SONDA — nome dos grupos e quem é Admin de fato. Temporária. */
migrate(
  function (app) {
    const out = { grupos: [], usuarios: [] }

    const ids = {}
    let pgG = 0
    while (pgG < 5) {
      let lg = []
      try {
        lg = app.findRecordsByFilter('grupos_usuarios', '', '', 100, pgG * 100)
      } catch (_) {
        break
      }
      if (!lg || !lg.length) break
      for (const g of lg) {
        ids[String(g.id)] = String(g.get('nome') || g.get('titulo') || '?')
        out.grupos.push({ id: String(g.id).slice(-6), nome: ids[String(g.id)] })
      }
      if (lg.length < 100) break
      pgG++
    }
    if (!out.grupos.length) {
      /* tenta outros nomes de coleção */
      for (const nome of ['grupos', 'grupo', 'perfis', 'roles']) {
        try {
          const r = app.findRecordsByFilter(nome, '', '', 3, 0)
          out.grupos.push({
            colecao: nome,
            n: r.length,
            amostra: r.map(function (x) {
              return String(x.get('nome') || x.get('titulo') || x.id)
            }),
          })
        } catch (_) {}
      }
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
        out.usuarios.push({
          email: String(u.getString('email')),
          grupo_id: gid ? gid.slice(-6) : '',
          grupo_nome: ids[gid] || '',
        })
      }
      if (lote.length < 200) break
      pg++
    }

    throw new Error('GRUPOS::' + JSON.stringify(out))
  },
  function (app) {},
)
