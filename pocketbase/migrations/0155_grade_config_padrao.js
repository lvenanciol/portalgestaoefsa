/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CONFIGURAÇÃO PADRÃO DAS GRADES — 30/11/2026
//
// PEDIDO DO DONO (repetido em 6 itens da lista):
//   "Toda personalização da tela, colunas, redimensionamento, reposicionamento,
//    troca de nome das colunas, deve ser salvo/persistido por usuário mas,
//    quando não houver personalização a configuração padrão/default da tela é
//    do usuário admin lvenanciol@gmail.com"
//
// COMO FUNCIONA
//   1. Cada usuário personaliza a grade → grava `grid:<id>` no localStorage
//      (comportamento que JÁ existia e continua igual)
//   2. Quando outro usuário abre a MESMA grade sem personalização, o front
//      consulta esta coleção e aplica a configuração do admin
//   3. Se o admin nunca personalizou aquela grade, vale o default do código
//
// POR QUE UMA COLEÇÃO E NÃO SÓ localStorage
//   localStorage não cruza navegadores nem usuários. Para "a configuração
//   padrão é a do admin", ela precisa viver no servidor.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('grade_config_padrao')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'grade_config_padrao', type: 'base' })

    // id da grade no front (ex.: "pc-nivel-perda-pai", "casafruti-inv-lojas")
    col.fields.add(new TextField({ name: 'grade_id', required: true, max: 200 }))
    // conteúdo da personalização em JSON (ordem, larguras, ocultas, rótulos)
    col.fields.add(new JSONField({ name: 'config', required: true, maxSize: 20000 }))
    // quem definiu — guardamos o e-mail para auditoria
    col.fields.add(new TextField({ name: 'definido_por', required: false, max: 200 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // leitura: qualquer usuário autenticado (é o default que todos aplicam)
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    // escrita: só quem define o padrão (admin)
    col.createRule = '@request.auth.id != "" && @request.auth.email = "lvenanciol@gmail.com"'
    col.updateRule = '@request.auth.id != "" && @request.auth.email = "lvenanciol@gmail.com"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.email = "lvenanciol@gmail.com"'

    col.indexes = ['CREATE UNIQUE INDEX idx_gcp_grade ON grade_config_padrao (grade_id)']

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findByCollectionNameOrId('grade_config_padrao'))
    } catch (_) {
      /* já não existe */
    }
  },
)
