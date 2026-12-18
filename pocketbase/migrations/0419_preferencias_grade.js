/// <reference path="../pb_data/types.d.ts" />
/**
 * PREFERÊNCIAS DE GRADE POR USUÁRIO — item B autorizado em 18/12/2026.
 *
 * O DONO, três vezes: "as colunas devem ser memorizadas por usuário para que ao
 * sair e voltar da tela ou do sistema as alterações fiquem salvas e
 * persistidas".
 *
 * POR QUE A SOLUÇÃO ANTERIOR NÃO BASTAVA
 *   A configuração vivia só em `localStorage`, com a chave
 *   `grid:<email>@<grade>`. Isso é POR NAVEGADOR, não por usuário: em outro
 *   computador, outro perfil do Chrome ou aba anônima, a configuração não
 *   aparece. O dono usa Chrome e reporta que "não persiste" — é exatamente o
 *   sintoma de uma preferência presa ao navegador.
 *
 * ESTA COLEÇÃO
 *   · uma linha por (usuario, grade_id): o índice único garante isso;
 *   · `config` guarda o mesmo JSON que hoje vai para o localStorage
 *     (ordem, larguras, ocultas, rotulos, ordemAtiva);
 *   · regra de acesso: cada usuário lê e grava SÓ a própria linha
 *     (`@request.auth.id = usuario`), o que resolve o isolamento sem depender
 *     de e-mail — e-mail muda, id não.
 *
 * O localStorage CONTINUA sendo usado como cache local: a tela abre com a
 * configuração dele na hora e, quando a resposta do servidor chega, ela manda.
 * Assim não há tela piscando nem espera de rede para renderizar.
 */
migrate(
  function (app) {
    let col = null
    try {
      col = app.findCollectionByNameOrId('preferencias_grade')
    } catch (_) {
      col = new Collection({
        name: 'preferencias_grade',
        type: 'base',
        /* cada um só enxerga e altera a própria preferência */
        listRule: '@request.auth.id != "" && usuario = @request.auth.id',
        viewRule: '@request.auth.id != "" && usuario = @request.auth.id',
        createRule: '@request.auth.id != "" && usuario = @request.auth.id',
        updateRule: '@request.auth.id != "" && usuario = @request.auth.id',
        deleteRule: '@request.auth.id != "" && usuario = @request.auth.id',
      })

      col.fields.add(
        new RelationField({
          name: 'usuario',
          required: true,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
          cascadeDelete: true,
        }),
      )
      col.fields.add(new TextField({ name: 'grade_id', required: true, max: 120 }))
      col.fields.add(new TextField({ name: 'config', required: false, max: 200000 }))
      col.fields.add(new TextField({ name: 'origem', required: false, max: 40 }))

      /* uma linha por usuário + grade */
      col.indexes = [createIndex('idx_pref_grade_unica', true, 'usuario, grade_id', '')]

      app.save(col)
      console.log('[pref] colecao preferencias_grade criada')
    } else {
      console.log('[pref] colecao preferencias_grade ja existe')
    }
  },
  function (app) {
    try {
      const col = app.findCollectionByNameOrId('preferencias_grade')
      app.delete(col)
    } catch (_) {}
  },
)
