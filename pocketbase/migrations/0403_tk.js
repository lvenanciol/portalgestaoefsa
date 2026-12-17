/// <reference path="../pb_data/types.d.ts" />
/**
 * TAREFA TASK — por que as subtarefas nao aparecem? SO LEITURA.
 * Mede: campos da colecao, quantas subtarefas existem e como se vinculam.
 */
migrate(
  function (app) {
    const out = { campos: [], subtarefas: 0, amostra: [], com_tarefa_id: 0 }
    try {
      const col = app.findCollectionByNameOrId('tarefas')
      for (const f of col.fields || []) {
        out.campos.push(f.name)
      }
    } catch (e) {
      out.erro_campos = String(e).slice(0, 80)
    }
    try {
      const subs = app.findRecordsByFilter('tarefas', "vinculo_tipo = 'tarefa'", '-created', 5, 0)
      out.subtarefas = (subs || []).length
      for (const s of subs || []) {
        out.amostra.push({
          id: String(s.id).slice(0, 8),
          titulo: String(s.getString('titulo')).slice(0, 24),
          vinculo_tipo: s.getString('vinculo_tipo'),
          vinculo_id: String(s.getString('vinculo_id')).slice(0, 8),
          tem_tarefa_id: s.getString('tarefa_id') ? 1 : 0,
        })
      }
    } catch (e) {
      out.erro_subs = String(e).slice(0, 90)
    }
    throw new Error('TK::' + JSON.stringify(out))
  },
  function (app) {},
)
