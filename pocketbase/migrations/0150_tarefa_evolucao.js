/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// TELA DE TAREFA — EVOLUÇÃO (23/11/2026)
//
// O que esta migração cria:
//   1. `tarefas.entregavel`      — estrutura JSON VERSIONADA com itens
//                                  {ordem, nome, tipo, obrigatorio, confirmado}
//   2. `tarefas.dias_atraso`     — calculado no backend, exposto pronto
//   3. `tarefas.etapa_iniciada_em` — quando a etapa atual começou (legenda do rail)
//   4. `tarefas_eventos`         — trilha de auditoria APPEND-ONLY
//   5. `tarefas_config`          — retenção configurável (365 dias)
//
// REGRAS INVIOLÁVEIS materializadas aqui:
//   · A trilha é append-only: createRule para autenticado, UPDATE/DELETE = null
//     (nem o front nem a API conseguem alterar ou apagar evento).
//   · Todo evento grava autor, área, timestamp e origem.
//   · O contador "X de Y confirmados" NÃO é campo: é cálculo sobre os itens.
// ============================================================================

migrate(
  (app) => {
    // ------------------------------------------------------------------
    // 1. Campos novos em `tarefas`
    // ------------------------------------------------------------------
    const tarefas = app.findCollectionByNameOrId('tarefas')

    if (!tarefas.fields.getByName('entregavel')) {
      tarefas.fields.add(new JSONField({ name: 'entregavel', maxSize: 50000, required: false }))
    }
    if (!tarefas.fields.getByName('dias_atraso')) {
      tarefas.fields.add(new NumberField({ name: 'dias_atraso', required: false }))
    }
    if (!tarefas.fields.getByName('etapa_iniciada_em')) {
      tarefas.fields.add(new DateField({ name: 'etapa_iniciada_em', required: false }))
    }
    if (!tarefas.fields.getByName('concluida_em')) {
      tarefas.fields.add(new DateField({ name: 'concluida_em', required: false }))
    }
    app.save(tarefas)

    // ------------------------------------------------------------------
    // 2. Trilha de auditoria — append-only
    //
    // As regras são validadas na criação da coleção, então entram no mesmo
    // `new Collection`. updateRule/deleteRule = null é o que torna a trilha
    // IMUTÁVEL: nenhuma rota, nem o admin, apaga um evento pelo REST.
    // ------------------------------------------------------------------
    let eventos
    try {
      eventos = app.findCollectionByNameOrId('tarefas_eventos')
    } catch (_e) {
      eventos = new Collection({
        name: 'tarefas_eventos',
        type: 'base',
        fields: [
          { name: 'tarefa_id', type: 'text', required: true, max: 30 },
          {
            name: 'tipo',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: [
              'etapa',
              'prazo',
              'conteudo',
              'entregavel',
              'evidencia',
              'requisito',
              'criacao',
              'exclusao',
              'reabertura',
              'comentario',
              'responsavel',
            ],
          },
          { name: 'descricao', type: 'text', max: 500 },
          { name: 'de', type: 'text', max: 100 },
          { name: 'para', type: 'text', max: 100 },
          {
            name: 'direcao',
            type: 'select',
            maxSelect: 1,
            values: ['avanco', 'retrocesso', ''],
          },
          { name: 'autor_id', type: 'text', max: 40 },
          { name: 'autor_nome', type: 'text', max: 120 },
          { name: 'autor_area', type: 'text', max: 20 },
          {
            name: 'origem',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['web', 'api', 'email', 'importacao', 'sistema'],
          },
          { name: 'valor_anterior', type: 'json', maxSize: 20000 },
          { name: 'valor_novo', type: 'json', maxSize: 20000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        ],
        // APPEND-ONLY: cria e lê; nunca altera nem apaga.
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: null,
        deleteRule: null,
        indexes: ['CREATE INDEX idx_ev_tarefa ON tarefas_eventos (tarefa_id, created DESC)'],
      })
      app.save(eventos)
    }

    // ------------------------------------------------------------------
    // 3. Configuração de retenção (a tela LÊ, nunca fixa em código)
    // ------------------------------------------------------------------
    let cfg
    try {
      cfg = app.findCollectionByNameOrId('tarefas_config')
    } catch (_e) {
      cfg = new Collection({
        name: 'tarefas_config',
        type: 'base',
        fields: [
          { name: 'chave', type: 'text', required: true, max: 60 },
          { name: 'valor', type: 'text', max: 200 },
        ],
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: null,
        updateRule: null,
        deleteRule: null,
        indexes: ['CREATE UNIQUE INDEX idx_cfg_chave ON tarefas_config (chave)'],
      })
      app.save(cfg)
    }

    // semente da retenção (idempotente)
    try {
      app.findFirstRecordByFilter('tarefas_config', "chave = 'retencao_eventos_dias'")
    } catch (_e) {
      const colCfg = app.findCollectionByNameOrId('tarefas_config')
      const r = new Record(colCfg)
      r.set('chave', 'retencao_eventos_dias')
      r.set('valor', '365')
      app.save(r)
    }
  },
  (app) => {
    // down: remove o que esta migração criou
    try {
      const ev = app.findCollectionByNameOrId('tarefas_eventos')
      app.delete(ev)
    } catch (_e) {}
    try {
      const cfg = app.findCollectionByNameOrId('tarefas_config')
      app.delete(cfg)
    } catch (_e) {}
    try {
      const t = app.findCollectionByNameOrId('tarefas')
      for (const nome of ['entregavel', 'dias_atraso', 'etapa_iniciada_em', 'concluida_em']) {
        const f = t.fields.getByName(nome)
        if (f) t.fields.removeById(f.id)
      }
      app.save(t)
    } catch (_e) {}
  },
)
