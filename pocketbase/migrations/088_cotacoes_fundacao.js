/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 088 — COTAÇÕES: FUNDAÇÃO (Fase 0) — 10/12/2026
// ============================================================================
//
// Escopo: criar a estrutura. Nenhuma tela, nenhuma rota.
//
// DECISÕES DO DONO (10/12/2026) — aplicadas aqui:
//   1. Vínculo com projeto/tarefa/ata por RELAÇÃO REAL (não texto solto):
//      três relações anuláveis. Uma consulta com `expand`, integridade real.
//   2. Aprovação ÚNICA: `aprovador_id` + `prazo_aprovacao` na própria cotação.
//   3. SEM comparação com custo do Sankhya.
//
// FORNECEDORES: não há coleção nova. Usa `parceiros` (que já tem
// `tipo = 'Fornecedor'`). A sincronização com Sankhya TGFPAR entra na 089.
//
// ORDEM: cotação primeiro, porque 5 coleções a referenciam. Proposta e itens
// de proposta vêm depois porque se referenciam entre si.
//
// RLS: o gate de API em `api_gate.js` decide por módulo. As regras abaixo são
// a segunda tranca e exigem o módulo `cotacoes` concedido no grupo
// (fail-closed, mesma regra de MODULOS_EXPLICITOS): tela nova nasce SEM
// permissão para os grupos existentes.
// ============================================================================

migrate(
  (app) => {
    // ------------------------------------------------------------------
    // Regra padrão: sessão E módulo `cotacoes` concedido ao grupo.
    //
    // POR QUE NÃO `@request.auth.id != ''`: essa é a regra de
    // projetos/atas/parceiros e libera para QUALQUER autenticado. Aqui a
    // regra consulta o grupo e exige a chave explícita — quem não foi
    // liberado no Controle de Acessos não lê nem escreve.
    // ------------------------------------------------------------------
    const REGRA_COT =
      '@request.auth.id != "" && @request.auth.grupo_id.permissoes.cotacoes.ver = true'

    function colId(nome) {
      try {
        return app.findCollectionByNameOrId(nome).id
      } catch (_) {
        return ''
      }
    }
    const idProjetos = colId('projetos')
    const idTarefas = colId('tarefas')
    const idAtas = colId('atas_reunioes')
    const idParceiros = colId('parceiros')

    // ==================================================================
    // 1. COTAÇÕES — o agregado principal
    // ==================================================================
    const cotacoes = new Collection({
      name: 'cotacoes',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: REGRA_COT,
      deleteRule: REGRA_COT,
      fields: [
        { name: 'numero', type: 'text', required: true, max: 30 },
        { name: 'titulo', type: 'text', required: true, max: 190 },
        { name: 'descricao', type: 'text', max: 4000 },
        { name: 'empresa', type: 'text', max: 120 },
        { name: 'centro_resultado', type: 'text', max: 120 },
        {
          name: 'solicitante_id',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        {
          name: 'status',
          type: 'select',
          maxSelect: 1,
          values: [
            'rascunho',
            'aberta',
            'em_analise',
            'aguardando_aprovacao',
            'aprovada',
            'reprovada',
            'devolvida',
            'concluida',
            'cancelada',
          ],
        },
        {
          name: 'prioridade',
          type: 'select',
          maxSelect: 1,
          values: ['Baixa', 'Normal', 'Alta'],
        },
        { name: 'prazo_resposta', type: 'date' },
        { name: 'data_necessidade', type: 'date' },
        { name: 'moeda', type: 'text', max: 6 },
        { name: 'valor_estimado', type: 'number', onlyInt: false },

        // VÍNCULOS — decisão do dono: RELAÇÃO REAL, três colunas anuláveis.
        {
          name: 'projeto_id',
          type: 'relation',
          collectionId: idProjetos,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'tarefa_id',
          type: 'relation',
          collectionId: idTarefas,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'ata_id',
          type: 'relation',
          collectionId: idAtas,
          maxSelect: 1,
          cascadeDelete: false,
        },

        // APROVAÇÃO ÚNICA — decisão do dono. Sem tabela de alçadas.
        {
          name: 'aprovador_id',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'prazo_aprovacao', type: 'date' },
        { name: 'decidido_em', type: 'date' },
        { name: 'justificativa', type: 'text', max: 2000 },

        { name: 'anexos', type: 'file', maxSelect: 10, maxSize: 52428800 },
        { name: 'observacoes', type: 'text', max: 4000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cotacoes_numero ON cotacoes (numero)',
        'CREATE INDEX idx_cotacoes_status ON cotacoes (status)',
        'CREATE INDEX idx_cotacoes_prazo ON cotacoes (prazo_resposta)',
        'CREATE INDEX idx_cotacoes_projeto ON cotacoes (projeto_id)',
        'CREATE INDEX idx_cotacoes_tarefa ON cotacoes (tarefa_id)',
        'CREATE INDEX idx_cotacoes_ata ON cotacoes (ata_id)',
        'CREATE INDEX idx_cotacoes_aprovador ON cotacoes (aprovador_id)',
      ],
    })
    app.save(cotacoes)
    const cotacoesId = cotacoes.id

    // ==================================================================
    // 2. ITENS DA COTAÇÃO
    // ==================================================================
    const itens = new Collection({
      name: 'cotacoes_itens',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: REGRA_COT,
      deleteRule: REGRA_COT,
      fields: [
        {
          name: 'cotacao_id',
          type: 'relation',
          required: true,
          collectionId: cotacoesId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: 'ordem', type: 'number', onlyInt: true },
        { name: 'descricao', type: 'text', required: true, max: 500 },
        { name: 'especificacao', type: 'text', max: 2000 },
        { name: 'quantidade', type: 'number', onlyInt: false },
        { name: 'unidade', type: 'text', max: 12 },
        { name: 'valor_estimado_unitario', type: 'number', onlyInt: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_cotitens_cotacao ON cotacoes_itens (cotacao_id, ordem)'],
    })
    app.save(itens)
    const itensId = itens.id

    // ==================================================================
    // 3. FORNECEDORES CONVIDADOS — aponta para `parceiros`
    // ==================================================================
    const fornec = new Collection({
      name: 'cotacoes_fornecedores',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: REGRA_COT,
      deleteRule: REGRA_COT,
      fields: [
        {
          name: 'cotacao_id',
          type: 'relation',
          required: true,
          collectionId: cotacoesId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'parceiro_id',
          type: 'relation',
          required: true,
          collectionId: idParceiros,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'status_convite',
          type: 'select',
          maxSelect: 1,
          values: ['convidado', 'enviado', 'recusou', 'respondido'],
        },
        { name: 'enviado_em', type: 'date' },
        { name: 'respondido_em', type: 'date' },
        { name: 'observacao', type: 'text', max: 1000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cotforn_unico ON cotacoes_fornecedores (cotacao_id, parceiro_id)',
        'CREATE INDEX idx_cotforn_cotacao ON cotacoes_fornecedores (cotacao_id)',
      ],
    })
    app.save(fornec)

    // ==================================================================
    // 4. PROPOSTAS — uma por fornecedor, com VERSÃO
    //
    // `versao` é o que permite "solicitar alteração" sem destruir o
    // histórico: o fornecedor manda v2 e a v1 continua registrada.
    // ==================================================================
    const propostas = new Collection({
      name: 'cotacoes_propostas',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: REGRA_COT,
      deleteRule: REGRA_COT,
      fields: [
        {
          name: 'cotacao_id',
          type: 'relation',
          required: true,
          collectionId: cotacoesId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'parceiro_id',
          type: 'relation',
          required: true,
          collectionId: idParceiros,
          maxSelect: 1,
          cascadeDelete: false,
        },
        { name: 'versao', type: 'number', onlyInt: true },
        {
          name: 'status',
          type: 'select',
          maxSelect: 1,
          values: ['recebida', 'em_analise', 'selecionada', 'reprovada', 'devolvida'],
        },
        { name: 'valor_total', type: 'number', onlyInt: false },
        { name: 'prazo_entrega_dias', type: 'number', onlyInt: true },
        { name: 'data_entrega', type: 'date' },
        { name: 'condicao_pagamento', type: 'text', max: 120 },
        { name: 'validade_proposta', type: 'date' },
        { name: 'frete_incluso', type: 'bool' },
        { name: 'valor_frete', type: 'number', onlyInt: false },
        { name: 'anexo', type: 'file', maxSelect: 5, maxSize: 52428800 },
        { name: 'observacoes_fornecedor', type: 'text', max: 2000 },
        { name: 'observacoes_analise', type: 'text', max: 2000 },
        {
          name: 'recebido_por',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'recebido_em', type: 'date' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cotprop_versao ON cotacoes_propostas (cotacao_id, parceiro_id, versao)',
        'CREATE INDEX idx_cotprop_cotacao ON cotacoes_propostas (cotacao_id)',
        'CREATE INDEX idx_cotprop_status ON cotacoes_propostas (status)',
      ],
    })
    app.save(propostas)
    const propostasId = propostas.id

    // ==================================================================
    // 5. ITENS DA PROPOSTA — preço por item de cada fornecedor
    // ==================================================================
    const propItens = new Collection({
      name: 'cotacoes_propostas_itens',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: REGRA_COT,
      deleteRule: REGRA_COT,
      fields: [
        {
          name: 'proposta_id',
          type: 'relation',
          required: true,
          collectionId: propostasId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'cotacao_item_id',
          type: 'relation',
          required: true,
          collectionId: itensId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        { name: 'valor_unitario', type: 'number', onlyInt: false },
        { name: 'quantidade_ofertada', type: 'number', onlyInt: false },
        { name: 'marca_fabricante', type: 'text', max: 120 },
        { name: 'prazo_dias', type: 'number', onlyInt: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cotpropitem_unico ON cotacoes_propostas_itens (proposta_id, cotacao_item_id)',
        'CREATE INDEX idx_cotpropitem_proposta ON cotacoes_propostas_itens (proposta_id)',
      ],
    })
    app.save(propItens)

    // ==================================================================
    // 6. TRILHA DE EVENTOS — imutável (update/delete bloqueados na regra)
    //
    // Por que tabela separada: decisão de aprovação precisa de autor, data
    // e justificativa e não pode ser sobrescrita. É o que responde "quem
    // reprovou e por quê" seis meses depois.
    // ==================================================================
    const eventos = new Collection({
      name: 'cotacoes_eventos',
      type: 'base',
      listRule: REGRA_COT,
      viewRule: REGRA_COT,
      createRule: REGRA_COT,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'cotacao_id',
          type: 'relation',
          required: true,
          collectionId: cotacoesId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'tipo',
          type: 'select',
          maxSelect: 1,
          values: [
            'criacao',
            'abertura',
            'convite',
            'proposta_recebida',
            'proposta_selecionada',
            'envio_aprovacao',
            'aprovacao',
            'reprovacao',
            'solicitacao_alteracao',
            'conclusao',
            'cancelamento',
            'comentario',
          ],
        },
        { name: 'descricao', type: 'text', max: 2000 },
        { name: 'valor_novo', type: 'json', maxSize: 50000 },
        {
          name: 'autor_id',
          type: 'relation',
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'autor_nome', type: 'text', max: 190 },
        { name: 'autor_area', type: 'text', max: 120 },
        {
          name: 'origem',
          type: 'select',
          maxSelect: 1,
          values: ['web', 'email', 'whatsapp', 'sistema'],
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE INDEX idx_cotev_cotacao ON cotacoes_eventos (cotacao_id, created DESC)'],
    })
    app.save(eventos)

    console.log(
      '[088-cotacoes] estrutura criada: cotacoes, itens, fornecedores, propostas, propostas_itens, eventos',
    )
  },

  (app) => {
    // rollback: ordem inversa das dependências
    const nomes = [
      'cotacoes_eventos',
      'cotacoes_propostas_itens',
      'cotacoes_propostas',
      'cotacoes_fornecedores',
      'cotacoes_itens',
      'cotacoes',
    ]
    for (const nome of nomes) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
    console.log('[088-cotacoes] rollback concluido')
  },
)
