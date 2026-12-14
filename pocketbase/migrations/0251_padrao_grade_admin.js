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
 * O DEFEITO É DE AMARRAÇÃO, não de dado. As regras eram:
 *   create/update: @request.auth.id != "" && @request.auth.email = "lvenanciol@gmail.com"
 *
 * Isso congela o recurso em uma pessoa: se a conta mudar de e-mail, for
 * desativada ou outro Admin assumir, nenhuma grade consegue mais ser definida
 * como padrão.
 *
 * NOVA REGRA: qualquer usuário cujo `grupo_id` seja o grupo **Admin** pode
 * criar/atualizar o padrão. O id do grupo Admin (`scdvhx...`) é o que está
 * gravado nos usuários Admin hoje — medi: 1 usuário nele, 8 no Suprimentos.
 *
 * POR QUE PELO ID E NÃO PELO NOME: `@request.auth.grupo_id.nome` não resolve
 * na gramática do PocketBase (o campo de relação do usuário não é expandido
 * automaticamente na regra — testado e recusado). O id é estável e vem do
 * próprio registro do usuário, sem consulta extra.
 *
 * Leitura continua livre para qualquer autenticado: todo mundo precisa
 * aplicar o padrão quando não tem personalização própria.
 */
migrate(
  function (app) {
    const col = app.findCollectionByNameOrId('grade_config_padrao')

    /* o id completo do grupo Admin, lido do banco — não escrito à mão */
    let adminId = ''
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Admin'")
      adminId = String(g.id)
    } catch (e) {
      try {
        console.log('[padrao-grade] grupo Admin não encontrado: ' + String(e).slice(0, 80))
      } catch (_) {}
    }

    if (!adminId) {
      /* sem grupo Admin identificado: mantém a regra antiga em vez de abrir */
      try {
        console.log('[padrao-grade] sem grupo Admin — regras NÃO alteradas')
      } catch (_) {}
      return
    }

    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id = "' + adminId + '"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id = "' + adminId + '"'

    app.save(col)

    try {
      console.log('[padrao-grade] regras agora exigem grupo Admin (' + adminId.slice(-6) + ')')
    } catch (_) {}
  },
  function (app) {},
)
