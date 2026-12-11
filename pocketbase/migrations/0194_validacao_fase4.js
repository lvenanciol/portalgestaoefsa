/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0194 — ACESSO TEMPORÁRIO DE VALIDAÇÃO DA FASE 4 (10/12/2026)
//
// Mesmo padrão da 0191: senha vem do secret PGE_VALIDACAO_PASS (nunca do
// repositório), usuário explícito de validação, removido na migração seguinte.
//
// A Fase 4 exige DOIS perfis para provar a regra de alçada:
//   · validacao.cotacoes@pge.local   → aprovador (grupo Admin)
//   · validacao.solicitante@pge.local → solicitante, grupo Suprimentos
// Sem o segundo não há como provar que quem NÃO é o aprovador é recusado.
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

    const alvos = [
      {
        email: 'validacao.cotacoes@pge.local',
        nome: 'VALIDACAO aprovador — remover',
        grupo: 'Admin',
      },
      {
        email: 'validacao.solicitante@pge.local',
        nome: 'VALIDACAO solicitante — remover',
        grupo: 'Suprimentos',
      },
    ]

    for (let i = 0; i < alvos.length; i++) {
      const a = alvos[i]
      let rec = null
      try {
        rec = app.findAuthRecordByEmail('_pb_users_auth_', a.email)
      } catch (_) {
        rec = null
      }
      if (!rec) {
        const users = app.findCollectionByNameOrId('_pb_users_auth_')
        rec = new Record(users)
        rec.setEmail(a.email)
      }
      rec.setPassword(senha)
      rec.setVerified(true)
      rec.set('name', a.nome)
      rec.set('ativo', true)
      try {
        const g = app.findFirstRecordByFilter('grupos_permissao', 'nome = {:g}', { g: a.grupo })
        rec.set('grupo_id', g.id)
      } catch (_) {
        console.log('[validacao] grupo ' + a.grupo + ' não encontrado para ' + a.email)
      }
      app.save(rec)
    }
    console.log('[validacao] usuários de validação da Fase 4 prontos')
  },
  (app) => {
    const emails = ['validacao.cotacoes@pge.local', 'validacao.solicitante@pge.local']
    for (let i = 0; i < emails.length; i++) {
      try {
        app.delete(app.findAuthRecordByEmail('_pb_users_auth_', emails[i]))
      } catch (_) {}
    }
  },
)
