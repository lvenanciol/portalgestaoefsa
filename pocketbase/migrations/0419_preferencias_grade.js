/// <reference path="../pb_data/types.d.ts" />
/**
 * PREFERÊNCIAS DE GRADE POR USUÁRIO — item B autorizado em 18/12/2026.
 *
 * O DONO, três vezes: "as colunas devem ser memorizadas por usuário para que ao
 * sair e voltar da tela ou do sistema as alterações fiquem salvas e
 * persistidas".
 *
 * POR QUE O localStorage NÃO BASTAVA
 *   A configuração vivia só em `grid:<email>@<grade>` no navegador. Isso é POR
 *   NAVEGADOR, não por usuário: em outro computador, outro perfil do Chrome ou
 *   aba anônima, não aparece. O dono usa Chrome e relata "não persiste" — é
 *   exatamente o sintoma de preferência presa ao navegador.
 *
 * ESTA COLEÇÃO
 *   · uma linha por (usuario, grade_id) — a unicidade é garantida pelo código
 *     que grava (procura antes de criar), porque `createIndex` não existe neste
 *     runtime de migration (medido: ReferenceError);
 *   · `config` guarda o mesmo JSON de hoje (ordem, larguras, ocultas, rotulos);
 *   · regra de acesso: cada um lê e grava SÓ a própria linha, por ID (e-mail
 *     muda, id não).
 */
migrate(
  function (app) {
    let existe = true
    try {
      app.findCollectionByNameOrId('preferencias_grade')
    } catch (e) {
      existe = false
    }
    if (existe) {
      console.log('[pref] preferencias_grade ja existe — nada a fazer')
      return
    }

    const col = new Collection({
      name: 'preferencias_grade',
      type: 'base',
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

    app.save(col)
    console.log('[pref] colecao preferencias_grade criada')
  },
  function (app) {
    try {
      app.delete(app.findCollectionByNameOrId('preferencias_grade'))
    } catch (e) {
      /* sem colecao: nada a desfazer */
    }
  },
)
