/// <reference path="../pb_data/types.d.ts" />
/**
 * DESCRIÇÃO DA TAREFA: 1.000 -> 5.000 PALAVRAS (TAREFA TASK do dono, 22/12/2026)
 * =========================================================================
 * O DONO: "na tela tarefas a caixa descrição da tarefa está limitada a 1000
 * palavras e deve permitir até 5000 palavras".
 *
 * CAUSA RAIZ MEDIDA (sonda em 22/12/2026, lendo `collections.tarefas`):
 *   tarefas.descricao -> max = 1000
 * O campo é um `text` com teto de **1.000 CARACTERES** (não palavras) — o dono
 * leu como palavras porque o textarea corta a digitação no mesmo ponto.
 *
 * 5.000 PALAVRAS ~ 35.000 caracteres (média de 7 por palavra em português,
 * com espaço). Arredondo para **40.000** para não cortar texto legítimo.
 *
 * Não toco em mais nenhum campo: `titulo` continua 190 e `anexos` idem.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('tarefas')
    const campo = col.fields.getByName('descricao')
    if (!campo) {
      throw new Error('campo tarefas.descricao nao encontrado')
    }
    const antes = campo.max
    campo.max = 40000
    app.save(col)
    console.log('[tarefas] descricao.max ' + antes + ' -> ' + campo.max)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('tarefas')
    const campo = col.fields.getByName('descricao')
    if (campo) {
      campo.max = 1000
      app.save(col)
    }
  },
)
