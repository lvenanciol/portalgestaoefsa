/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const col = new Collection({
      name: 'book_casafruti_diario',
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
          max: 10,
          required: true,
          pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',
        },
        { name: 'codemp', type: 'number', required: true, onlyInt: true },
        { name: 'loja', type: 'text', max: 60 },
        { name: 'faturamento', type: 'number' },
        { name: 'cupons', type: 'number', onlyInt: true },
        { name: 'qtd', type: 'number' },
        { name: 'cmv_custo', type: 'number' },
        { name: 'cmv_pct', type: 'number' },
        { name: 'perdas', type: 'number' },
        { name: 'consumo', type: 'number' },
        { name: 'despesas', type: 'number' },
        { name: 'capex', type: 'number' },
        { name: 'fonte', type: 'text', max: 200 },
        { name: 'calculado_em', type: 'date' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_book_cf_diario_data_emp ON book_casafruti_diario (data_ref, codemp)',
        'CREATE INDEX idx_book_cf_diario_data ON book_casafruti_diario (data_ref)',
      ],
    })
    app.save(col)
    // A meta de CMV é a régua do semáforo; sem ela o CMV do Book fica N/D.
    // Entra no JSON de parâmetros do registro existente, sem sobrescrever nada.
    const cfg = app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
    let par = {}
    try {
      par = JSON.parse(cfg.getString('parametros') || '{}')
    } catch (_) {
      par = {}
    }
    if (par.cmv_meta_pct === undefined) {
      par.cmv_meta_pct = 0
      cfg.set('parametros', par)
      app.save(cfg)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_diario')
    if (app.findRecordsByFilter('book_casafruti_diario', '', 'id', 1, 0).length) {
      throw new Error(
        'A tabela diária contém dados. Apague os registros antes de reverter a estrutura.',
      )
    }
    app.delete(col)
  },
)
