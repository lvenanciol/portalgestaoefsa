/// <reference path="../pb_data/types.d.ts" />
/**
 * `lvenanciol@gmail.com` ESTÁ NO GRUPO ADMIN? — 14/12/2026
 * =======================================================
 * O campo é `grupo_id` (relação com `grupos`), não `grupos`.
 *
 * Isso importa porque a regra do padrão das grades (`GridConfiguravel`) só
 * grava o padrão global quando quem personaliza é `lvenanciol@gmail.com`. Se
 * ele NÃO estiver no grupo Admin, ou se o grupo Admin não tiver permissão de
 * escrita em `grade_config_padrao`, ninguém consegue atualizar o padrão — e a
 * coleção fica congelada nas 114 grades já gravadas.
 */
migrate(
  function (app) {
    const out = { usuarios: [], grupos: [], alvo: null }

    /* grupos existentes */
    let pgG = 0
    while (pgG < 5) {
      let lg = []
      try {
        lg = app.findRecordsByFilter('grupos', '', 'nome', 100, pgG * 100)
      } catch (eG) {
        out.grupos = { erro: String(eG).slice(0, 60) }
        break
      }
      if (!lg || !lg.length) break
      for (const g of lg) {
        out.grupos.push({ id: String(g.id).slice(-6), nome: String(g.getString('nome')) })
      }
      if (lg.length < 100) break
      pgG++
    }

    /* usuários com seu grupo */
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
            const g = app.findRecordById('grupos', gid)
            gNome = String(g.getString('nome'))
          } catch (_) {}
        }
        out.usuarios.push({
          email: String(u.getString('email')),
          ativo: !!u.get('ativo'),
          grupo_id: gid ? gid.slice(-6) : '',
          grupo_nome: gNome,
        })
      }
      if (lote.length < 200) break
      pg++
    }

    /* permissões da coleção grade_config_padrao */
    try {
      const c = app.findCollectionByNameOrId('grade_config_padrao')
      out.regras = {
        list: String(c.listRule || ''),
        view: String(c.viewRule || ''),
        create: String(c.createRule || ''),
        update: String(c.updateRule || ''),
      }
    } catch (eR) {
      out.regras = { erro: String(eR).slice(0, 60) }
    }

    throw new Error('ADMIN_CHECK::' + JSON.stringify(out))
  },
  function (app) {},
)
