/// <reference path="../pb_data/types.d.ts" />
/**
 * BOOK CASAFRUTI — P4 · parecer por dia (26/12/2026)
 * ================================================
 * Guarda o parecer escrito pela IA para uma data, com a PROVA da conferência:
 * `conferencia` diz se todos os números citados existiam no JSON do dia e
 * quantas tentativas foram necessárias.
 *
 * `parecer` é o JSON do dia congelado no momento em que o texto foi aceito —
 * é contra ele que a conferência foi feita. Guardar o JSON junto é o que
 * permite reauditar depois: se a regra de cálculo mudar, este parecer continua
 * ligado ao dado que o gerou, e não ao dado de hoje.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'book_casafruti_parecer',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'data_ref',
          type: 'text',
          required: true,
          max: 10,
          pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
        },
        { name: 'texto', type: 'text', required: true, max: 8000 },
        { name: 'parecer', type: 'text', max: 200000 },
        { name: 'conferencia', type: 'text', max: 20000 },
        { name: 'modelo', type: 'text', max: 40 },
        { name: 'criado_em', type: 'text', max: 40 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_book_cf_parecer_data ON book_casafruti_parecer (data_ref)',
      ],
    })
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_parecer')
    if (app.findRecordsByFilter('book_casafruti_parecer', '', 'id', 1, 0).length) {
      throw new Error('A coleção de pareceres tem dados. Apague os registros antes de reverter.')
    }
    app.delete(col)
  },
)
