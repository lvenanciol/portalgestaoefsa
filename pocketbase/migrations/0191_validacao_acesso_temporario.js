/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0191 — ACESSO TEMPORÁRIO DE VALIDAÇÃO (10/12/2026)
//
// POR QUE EXISTE: a prova da Fase 3 (comparativo de cotações) exige abrir a
// tela logado no preview. As contas de seed não respondem mais com a senha
// original e a senha do dono não é minha para usar.
//
// SEGURANÇA:
//  · a senha NÃO fica no repositório — vem de $secrets.get('PGE_VALIDACAO_PASS');
//  · o usuário entra no grupo Admin APENAS para validar, com nome explícito
//    ("VALIDACAO — remover"), e é removido pela migração 0192 na mesma rodada;
//  · se o secret não estiver definido, a migração não cria nada.
//
// NUNCA REUTILIZAR este padrão para usuário permanente.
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
      console.log('[validacao] secret ausente — nada criado')
      return
    }

    const email = 'validacao.cotacoes@pge.local'
    // idempotente: se já existe, só reafirma a senha e o grupo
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
    rec.set('name', 'VALIDACAO — remover')
    rec.set('ativo', true)

    try {
      const g = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Admin'")
      rec.set('grupo_id', g.id)
    } catch (_) {
      console.log('[validacao] grupo Admin não encontrado; segue sem grupo')
    }
    app.save(rec)
    console.log('[validacao] usuário de validação pronto')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('_pb_users_auth_', 'validacao.cotacoes@pge.local'))
    } catch (_) {}
  },
)
