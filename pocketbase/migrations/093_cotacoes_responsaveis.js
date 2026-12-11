/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 093 — COTAÇÕES: RESPONSÁVEIS, PARCEIROS E MULTI-APROVADOR (11/12/2026)
// ============================================================================
//
// PEDIDO DO DONO (TAREFA COTAÇÃO, 11/12/2026):
//   e) inserir "responsável" e "parceiros/contatos responsáveis" iguais aos da
//      tela Tarefas;
//   f) o campo aprovador deve listar todos os parceiros/contatos responsáveis
//      para MULTISSELEÇÃO — mais de um pode aprovar;
//   d) os vínculos (projeto/tarefa/ata) só aparecem quando os envolvidos
//      coincidem — por isso `responsaveis_ids` é relação REAL com users, a
//      mesma régua que `tarefas` usa para achar os envolvidos.
//
// CAMPOS NOVOS EM `cotacoes` (nada de coleção nova: o agregado já existe):
//   responsavel            texto  — igual a tarefas.responsavel ("[ CEO ] LÉO")
//   parceiros              JSON   — array de ids de `parceiros` (igual a tarefas)
//   responsaveis_ids       relação users (20) — resolvido de responsável+parceiros
//   aprovador_ids          relação users (20) — um ou mais aprovadores
//   centro_resultado_codigo texto — CODCENCUS do Sankhya (TSICUS)
//
// COMPATIBILIDADE: `aprovador_id` (singular) CONTINUA existindo e é preenchido
// com o primeiro aprovador. A decisão no servidor aceita as duas formas, então
// nenhuma cotação antiga perde o aprovador.
//
// BACKFILL: toda cotação com `aprovador_id` ganha `aprovador_ids = [id]`.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes')
    const idUsers = app.findCollectionByNameOrId('_pb_users_auth_').id

    if (!col.fields.getByName('responsavel')) {
      col.fields.add(new TextField({ name: 'responsavel', max: 120 }))
    }
    if (!col.fields.getByName('parceiros')) {
      col.fields.add(new JSONField({ name: 'parceiros', maxSize: 20000 }))
    }
    if (!col.fields.getByName('responsaveis_ids')) {
      col.fields.add(
        new RelationField({
          name: 'responsaveis_ids',
          collectionId: idUsers,
          maxSelect: 20,
          cascadeDelete: false,
        }),
      )
    }
    if (!col.fields.getByName('aprovador_ids')) {
      col.fields.add(
        new RelationField({
          name: 'aprovador_ids',
          collectionId: idUsers,
          maxSelect: 20,
          cascadeDelete: false,
        }),
      )
    }
    if (!col.fields.getByName('centro_resultado_codigo')) {
      col.fields.add(new TextField({ name: 'centro_resultado_codigo', max: 40 }))
    }
    app.save(col)

    // índice do aprovador múltiplo (a decisão consulta por ele)
    try {
      const atual = app.findCollectionByNameOrId('cotacoes')
      const tem = (atual.indexes || []).some(
        (i) => String(i).indexOf('idx_cotacoes_aprovador_ids') >= 0,
      )
      if (!tem) {
        atual.indexes = atual.indexes.concat([
          'CREATE INDEX idx_cotacoes_aprovador_ids ON cotacoes (aprovador_ids)',
        ])
        app.save(atual)
      }
    } catch (e) {
      console.log('[093-cotacoes] indice aprovador_ids: ' + String(e).slice(0, 120))
    }

    // BACKFILL: aprovador_id -> aprovador_ids
    let migradas = 0
    try {
      const lista = app.findRecordsByFilter('cotacoes', "id != ''", '', 5000, 0)
      for (const c of lista) {
        const antigo = String(c.getString('aprovador_id') || '')
        if (!antigo) continue
        let atuais = []
        try {
          const raw = c.get('aprovador_ids')
          if (Array.isArray(raw)) atuais = raw.map(String)
          else {
            const s = c.getString('aprovador_ids')
            if (s) {
              const a = JSON.parse(s)
              if (Array.isArray(a)) atuais = a.map(String)
            }
          }
        } catch (_) {}
        if (atuais.indexOf(antigo) >= 0) continue
        atuais.push(antigo)
        c.set('aprovador_ids', atuais)
        app.save(c)
        migradas++
      }
      console.log('[093-cotacoes] aprovador_ids preenchido em ' + migradas + ' cotação(ões)')
    } catch (e) {
      console.log('[093-cotacoes] backfill: ' + String(e).slice(0, 140))
    }

    try {
      const c2 = app.findCollectionByNameOrId('cotacoes')
      console.log(
        '[093-cotacoes] campos: ' +
          [
            'responsavel',
            'parceiros',
            'responsaveis_ids',
            'aprovador_ids',
            'centro_resultado_codigo',
          ]
            .map((n) => n + '=' + (c2.fields.getByName(n) ? 'ok' : 'FALTA'))
            .join(' '),
      )
    } catch (_) {}
  },

  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cotacoes')
      for (const nome of [
        'responsavel',
        'parceiros',
        'responsaveis_ids',
        'aprovador_ids',
        'centro_resultado_codigo',
      ]) {
        try {
          col.fields.removeByName(nome)
        } catch (_) {}
      }
      try {
        col.indexes = (col.indexes || []).filter(
          (i) => String(i).indexOf('idx_cotacoes_aprovador_ids') < 0,
        )
      } catch (_) {}
      app.save(col)
    } catch (_) {}
    console.log('[093-cotacoes] rollback concluido')
  },
)
