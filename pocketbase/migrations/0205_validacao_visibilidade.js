/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0205 — VALIDAÇÃO DE VISIBILIDADE DAS COTAÇÕES (temporária)
// ============================================================================
//
// OBJETIVO: provar o pedido do dono — "garantir que usuários admin vejam TODAS
// as cotações de TODOS os usuários" — com dois usuários reais autenticados,
// não por leitura de código.
//
// O QUE ESTA MIGRAÇÃO FAZ:
//   · cria a conta  TEMP-VIS-ADMIN  no grupo Admin
//   · cria a conta  TEMP-VIS-USER   no grupo Comercial
//   · cria uma cotação de propriedade do TEMP-VIS-USER
//
// A prova (fora daqui): o TEMP-VIS-USER vê a própria cotação; o TEMP-VIS-ADMIN
// vê a mesma cotação mesmo não sendo solicitante nem aprovador.
//
// A MIGRAÇÃO SEGUINTE (0206) APAGA as duas contas e a cotação de teste.
// Nunca reutilizar estas contas para nada permanente.
// ============================================================================
migrate(
  (app) => {
    const gAdmin = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Admin'")
    const gComercial = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Comercial'")

    const colUsers = app.findCollectionByNameOrId('users')

    function criarSeNaoExistir(email, nome, grupoId) {
      try {
        const existe = app.findAuthRecordByEmail('users', email)
        if (existe) {
          console.log('[vis] já existe: ' + email)
          return existe
        }
      } catch (_) {}

      const u = new Record(colUsers)
      u.set('email', email)
      u.set('name', nome)
      u.set('password', 'VisTest#2026')
      u.set('passwordConfirm', 'VisTest#2026')
      u.set('grupo_id', grupoId)
      u.set('ativo', true)
      app.save(u)
      console.log('[vis] criado: ' + email)
      return u
    }

    const uAdmin = criarSeNaoExistir('temp.vis.admin@pge.local', '[TEMP] Vis Admin', gAdmin.id)
    const uUser = criarSeNaoExistir(
      'temp.vis.user@pge.local',
      '[TEMP] Vis Comercial',
      gComercial.id,
    )

    // cotação de propriedade do usuário não-admin
    let cot = null
    try {
      cot = app.findFirstRecordByFilter('cotacoes', "numero = 'COT-VIS-TESTE'")
    } catch (_) {}

    if (!cot) {
      const colCot = app.findCollectionByNameOrId('cotacoes')
      cot = new Record(colCot)
      cot.set('numero', 'COT-VIS-TESTE')
      cot.set('titulo', 'TESTE DE VISIBILIDADE — apagar')
      cot.set('status', 'aberta')
      cot.set('solicitante_id', uUser.id)
      cot.set('empresa', 'Casafruti')
      app.save(cot)
      console.log('[vis] cotação de teste criada')
    }

    console.log('[vis] admin=' + uAdmin.id + ' user=' + uUser.id + ' cotacao=' + cot.id)
  },
  (app) => {
    console.log('[vis] rollback não apaga (a 0206 faz a limpeza)')
  },
)
