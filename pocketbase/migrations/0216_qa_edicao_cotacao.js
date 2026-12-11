/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0216 — ACESSO TEMPORÁRIO PARA VALIDAR A EDIÇÃO DAS COTAÇÕES (11/12/2026)
// ============================================================================
// Mesmo padrão da 0194/0212. A conta é removida na 0217 e o secret PGE_QA_PASS
// é apagado junto. Serve para abrir o preview autenticado e provar NA TELA:
//   1) editar Resumo, Aprovação, Vínculos, Itens e Fornecedores;
//   2) rodapé de mensagens sem erro;
//   3) Empresa/Centro alinhados.
// ============================================================================
migrate(
  (app) => {
    let senha = ''
    try {
      senha = $secrets.get('PGE_QA_PASS')
    } catch (_) {
      senha = ''
    }
    if (!senha) {
      console.log('[qa-edicao] secret ausente — nada criado')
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
    rec.set('name', 'VALIDACAO edicao — remover')
    rec.set('ativo', true)
    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: 'Admin' })
      rec.set('grupo_id', g.id)
    } catch (_) {
      console.log('[qa-edicao] grupo Admin não encontrado')
    }
    app.save(rec)
    console.log('[qa-edicao] usuário temporário pronto')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
    } catch (_) {}
  },
)
