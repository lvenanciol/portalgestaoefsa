/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CMV AGREGADO POR GRUPO — CASAFRUTI (29/11/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O CMV por grupo = SUM(quantidade do produto × custo do produto).
// O custo correto vem de `casafruti_custo` (CUSSEMICM, validado 180/180
// contra CFSA_GET_CUS_MED_SEM_ICMS).
//
// MEDIDO: calcular isso no clique exige cruzar 17.448 combinações
// produto×janela POR EMPRESA (nov/2026, empresa 4). São ~175 mil no total,
// e o DbExplorer corta em 5.000 por consulta. Não cabe numa requisição.
//
// Então o cruzamento acontece na CARGA (cron 22:00 ou link "Atualizar custo
// agora"), e aqui fica o RESULTADO já somado: ~100 linhas por empresa
// (12 grupos pai + ~92 subgrupos).
//
// A LEITURA é local e instantânea: o hook faz uma consulta simples por
// (ano, mês, empresa, nível) e recebe o custo pronto.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_cmv_grupo')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_cmv_grupo', type: 'base' })

    col.fields.add(new TextField({ name: 'periodo', required: true, max: 8 })) // AAAAMM
    col.fields.add(new NumberField({ name: 'codemp', required: true }))
    // nivel: 'pai' (grupo de topo) ou 'filho' (subgrupo)
    col.fields.add(new TextField({ name: 'nivel', required: true, max: 8 }))
    col.fields.add(new NumberField({ name: 'codgrupo', required: true }))
    col.fields.add(new TextField({ name: 'grupo', required: false, max: 200 }))

    // custo e quantidade por janela (1=mês, 2=ano anterior, 3=mês anterior)
    col.fields.add(new NumberField({ name: 'custo_mes', required: false }))
    col.fields.add(new NumberField({ name: 'custo_aa', required: false }))
    col.fields.add(new NumberField({ name: 'custo_ma', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_mes', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_aa', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_ma', required: false }))

    // quantos produtos entraram e quantos ficaram sem custo (auditoria)
    col.fields.add(new NumberField({ name: 'produtos', required: false }))
    col.fields.add(new NumberField({ name: 'sem_custo', required: false }))
    col.fields.add(new TextField({ name: 'fonte', required: false, max: 60 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'

    col.indexes = [
      'CREATE UNIQUE INDEX idx_cmg_chave ON casafruti_cmv_grupo (periodo, codemp, nivel, codgrupo)',
      'CREATE INDEX idx_cmg_busca ON casafruti_cmv_grupo (periodo, nivel)',
    ]

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('casafruti_cmv_grupo'))
    } catch (_) {
      /* já não existe */
    }
  },
)
