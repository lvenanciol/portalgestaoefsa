/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// ITEM 1 DO DONO (23/11/2026)
//
// "Permitir/incluir aos usuários do grupo 'admin' CRUD dos possíveis status
//  exibidos na tela de tarefas."
//
// Os status estavam HARDCODED no front (ETAPAS em TarefaDetalheModal.tsx e
// as colunas do Kanban). Este projeto cria a coleção `tarefas_status`, que
// vira a fonte única: a tela lê daqui e o grupo Admin pode criar, renomear,
// reordenar, desativar e excluir pelo Controle de Acessos.
//
// Idempotente: se a coleção já existir, apenas garante os campos e o seed.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('tarefas_status')
    } catch (_) {
      col = null
    }

    if (!col) {
      col = new Collection({
        name: 'tarefas_status',
        type: 'base',
      })
      // campos mínimos de sistema
      col.fields.add(new TextField({ name: 'chave', required: true, max: 40 }))
      col.fields.add(new TextField({ name: 'rotulo', required: true, max: 60 }))
      col.fields.add(new TextField({ name: 'rotulo_curto', required: false, max: 20 }))
      col.fields.add(new TextField({ name: 'cor', required: false, max: 20 }))
      col.fields.add(new NumberField({ name: 'ordem', required: false }))
      col.fields.add(new BoolField({ name: 'ativo' }))
      col.fields.add(new BoolField({ name: 'finaliza' }))
      col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
      col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

      // Regras: leitura para qualquer autenticado (a tela precisa);
      // escrita só para o grupo Admin.
      const adminRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
      const leituraRule = '@request.auth.id != ""'
      col.listRule = leituraRule
      col.viewRule = leituraRule
      col.createRule = adminRule
      col.updateRule = adminRule
      col.deleteRule = adminRule

      col.indexes = ['CREATE UNIQUE INDEX idx_status_chave ON tarefas_status (chave)']

      app.save(col)
    }

    // ------------------------------------------------------------------
    // SEED — os 5 status que a tela já usa hoje, na ordem atual.
    // Só cria o que não existe (idempotente).
    // ------------------------------------------------------------------
    const iniciais = [
      {
        chave: 'triagem',
        rotulo: 'Triagem',
        curto: 'Triagem',
        cor: '#94A3B8',
        ordem: 0,
        finaliza: false,
      },
      {
        chave: 'a_fazer',
        rotulo: 'A Fazer',
        curto: 'A Fazer',
        cor: '#3B82F6',
        ordem: 1,
        finaliza: false,
      },
      {
        chave: 'em_andamento',
        rotulo: 'Em Andamento',
        curto: 'Andamento',
        cor: '#F59E0B',
        ordem: 2,
        finaliza: false,
      },
      {
        chave: 'bloqueado',
        rotulo: 'Bloqueado',
        curto: 'Bloqueado',
        cor: '#EF4444',
        ordem: 3,
        finaliza: false,
      },
      {
        chave: 'concluido',
        rotulo: 'Concluído',
        curto: 'Concluído',
        cor: '#1B5E20',
        ordem: 4,
        finaliza: true,
      },
    ]

    for (let i = 0; i < iniciais.length; i++) {
      const it = iniciais[i]
      let existe = null
      try {
        existe = app.findFirstRecordByFilter('tarefas_status', 'chave = {:c}', { c: it.chave })
      } catch (_) {
        existe = null
      }
      if (existe) continue

      const rec = new Record(col)
      rec.set('chave', it.chave)
      rec.set('rotulo', it.rotulo)
      rec.set('rotulo_curto', it.curto)
      rec.set('cor', it.cor)
      rec.set('ordem', it.ordem)
      rec.set('ativo', true)
      rec.set('finaliza', it.finaliza)
      app.save(rec)
    }
  },
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('tarefas_status')
      app.delete(c)
    } catch (_) {
      // já não existe
    }
  },
)
