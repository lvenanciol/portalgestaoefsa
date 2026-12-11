/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0204 — MENSAGENS DA COTAÇÃO (11/12/2026)
// ============================================================================
//
// PEDIDO DO DONO (item a): "incluir na tela cotação sidebar à direita da tela
// para exibir/permitir mensagens e histórico iguais ao existente na tela de
// tarefas".
//
// A tela de tarefas separa duas coisas que NÃO podem se misturar:
//   · tarefas_chat    → conversa entre pessoas
//   · tarefas_eventos → trilha automática do sistema
//
// Cotações já tem a trilha (`cotacoes_eventos`, gravada pelos hooks). Falta a
// conversa — é o que esta coleção cria.
//
// CAMPOS:
//   cotacao_id  → a cotação da conversa (exigido pelo filtro do painel)
//   autor       → nome exibido (o mesmo das mensagens de tarefa)
//   autor_id    → usuário do portal (para o "sou eu" e o avatar)
//   autor_email → contato do autor (parceiro externo não tem user)
//   texto       → o corpo da mensagem
//   anexo       → um arquivo opcional por mensagem
//
// ACESSO: quem vê a cotação vê e escreve na conversa. Mesma régua da coleção
// `cotacoes` (Admin, grupo com matriz configurada, ou concessão explícita).
// Isolar por pessoa quebraria o propósito: a conversa é do time da cotação.
// ============================================================================
migrate(
  (app) => {
    let existe = false
    try {
      app.findCollectionByNameOrId('cotacoes_mensagens')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log('[cotacoes_mensagens] já existe')
      return
    }

    const regra =
      '@request.auth.id != "" && (' +
      '@request.auth.grupo_id.nome = "Admin" || ' +
      '(@request.auth.grupo_id.permissoes.botoes != null && @request.auth.grupo_id.permissoes.botoes != "") || ' +
      '@request.auth.grupo_id.permissoes.cotacoes.ver = true)'

    const col = new Collection({
      name: 'cotacoes_mensagens',
      type: 'base',
      listRule: regra,
      viewRule: regra,
      createRule: regra,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'cotacao_id',
          type: 'relation',
          required: true,
          collectionId: app.findCollectionByNameOrId('cotacoes').id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: 'autor', type: 'text', required: true, max: 190 },
        {
          name: 'autor_id',
          type: 'relation',
          required: false,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'autor_email', type: 'text', required: false, max: 190 },
        { name: 'texto', type: 'text', required: false, max: 8000 },
        {
          name: 'anexo',
          type: 'file',
          required: false,
          maxSelect: 1,
          maxSize: 52428800,
        },
      ],
      indexes: ['CREATE INDEX idx_cotacoes_msg_cotacao ON cotacoes_mensagens (cotacao_id)'],
    })

    app.save(col)
    console.log('[cotacoes_mensagens] criada')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cotacoes_mensagens')
      app.delete(col)
      console.log('[cotacoes_mensagens] removida no rollback')
    } catch (_) {}
  },
)
