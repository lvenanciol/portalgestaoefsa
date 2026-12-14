/// <reference path="../pb_data/types.d.ts" />
/**
 * PADRÃO DAS GRADES DEIXA DE DEPENDER DE UM E-MAIL — 14/12/2026
 * ============================================================
 * PENDÊNCIA: "`grade_config_padrao` travada em lvenanciol@gmail.com".
 *
 * MEDIDO (14/12/2026):
 *   · 114 grades com padrão gravado, TODAS com `definido_por` =
 *     lvenanciol@gmail.com;
 *   · ele existe, está ativo e É do grupo Admin — hoje nada está quebrado;
 *   · mas é o ÚNICO no grupo Admin (os outros 8 usuários são Suprimentos).
 *
 * O DEFEITO É DE AMARRAÇÃO, não de dado. As regras da coleção eram:
 *   create/update: @request.auth.id != "" && @request.auth.email = "lvenanciol@gmail.com"
 *
 * Isso congela o recurso em uma pessoa: se a conta mudar de e-mail, for
 * desativada ou outro Admin assumir, nenhuma grade consegue mais ser definida
 * como padrão — e a coleção fica parada no que já está gravado.
 *
 * NOVA REGRA: qualquer usuário do grupo **Admin** pode criar/atualizar o
 * padrão. A checagem é por `grupo_id` → `grupos_permissao.nome = "Admin"`,
 * que é a MESMA definição usada pelo app (`usePermissoes().isAdmin`), em vez
 * de um endereço de e-mail escrito à mão.
 *
 * Leitura continua para qualquer usuário autenticado: todo mundo precisa
 * aplicar o padrão quando não tem personalização própria.
 *
 * O grupo Admin é identificado pelo nome, não pelo id fixo — se um dia o grupo
 * for recriado, a regra continua valendo.
 */
migrate(
  function (app) {
    const col = app.findCollectionByNameOrId('grade_config_padrao')

    /* regra: auth existe E o grupo do usuário se chama "Admin" */
    const regraAdmin =
      '@request.auth.id != "" && ' +
      '(grupos_permissao:grupo_id.nome ?= "Admin" || ' +
      '@request.auth.grupo_id.nome ?= "Admin")'

    /* leitura: qualquer autenticado (todo mundo aplica o padrão) */
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = regraAdmin
    col.updateRule = regraAdmin

    app.save(col)

    try {
      console.log('[padrao-grade] regras atualizadas para grupo Admin')
    } catch (_) {}
  },
  function (app) {},
)
