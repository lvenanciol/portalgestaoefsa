// Restringe a LISTAGEM de casafruti_custo e casafruti_cmv_grupo ao grupo Admin.
// Antes: qualquer autenticado listava. Agora: só Admin (superuser passa por padrão).
// Create/update/delete e as regras de view já são Admin-only e não são alterados.
migrate(
  (app) => {
    const LIST_RULE_ADMIN = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    const nomes = ['casafruti_custo', 'casafruti_cmv_grupo']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
      col.listRule = LIST_RULE_ADMIN
      app.save(col)
    }
  },
  (app) => {
    const LIST_RULE_ANTERIOR = '@request.auth.id != ""'
    const nomes = ['casafruti_custo', 'casafruti_cmv_grupo']
    for (let i = 0; i < nomes.length; i++) {
      const col = app.findCollectionByNameOrId(nomes[i])
      col.listRule = LIST_RULE_ANTERIOR
      app.save(col)
    }
  },
)
