/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0212 — ACESSO TEMPORÁRIO PARA VALIDAR EMPRESA/CENTRO NAS COTAÇÕES
// (11/12/2026)
// ============================================================================
//
// Mesmo padrão da 0194: a senha vem do secret PGE_VALIDACAO_PASS (nunca do
// repositório) e a conta é removida na migração seguinte (0213).
//
// Serve para abrir o preview autenticado e provar NA TELA os itens a/b do dono:
//   a) empresa com ícone + centro de resultado na caixa Resumo da sidebar;
//   b) Empresa e Centro de resultado como dropdown na edição do detalhe.
// ============================================================================
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_VALIDACAO_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) {
      console.log('[qa-centro] secret ausente — nada criado')
      return
    }

    const email = 'validacao.cotacoes@pge.local'
    let rec = null
    try {
      rec = app.findAuthRecordByEmail('_pb_users_auth_', email)
    } catch (_) {
      rec = null
    }
    if (!rec) {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      rec = new Record(users)
      rec.setEmail(email)
    }
    rec.setPassword(senha)
    rec.setVerified(true)
    rec.set('name', 'VALIDACAO empresa/centro — remover')
    rec.set('ativo', true)
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: 'Admin' })
      rec.set('grupo_id', g.id)
    } catch (_) {
      console.log('[qa-centro] grupo Admin não encontrado')
    }
    app.save(rec)
    console.log('[qa-centro] usuário temporário pronto: ' + email)
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
    } catch (_) {}
  },
)
