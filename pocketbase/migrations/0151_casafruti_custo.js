/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CUSTO MÉDIO POR (PRODUTO, EMPRESA, DATA) — CASAFRUTI (29/11/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O custo do CMV tem de ser `CFSA_GET_CUS_MED_SEM_ICMS` — a regra do ERP.
// Mas MEDIDO: a função custa ~1,8 s por chamada, e o mês tem 291.214
// combinações produto x empresa x data. Chamar por linha estoura 45 s.
//
// E o `AVG(CUSMED)` que estava no lugar estava ERRADO: não é custo médio, é
// média de lotes. Medido no produto 1001 (empresa 4):
//   AVG(CUSMED) = 6,8333  (lotes 20,50 / 0,00 / 0,00)
//   CFSA        = 20,5000  ← correto
//
// A SAÍDA
// -------
// A função `CFSA_GET_CUS_MED_SEM_ICMS(p, d, e, c)` é, por dentro:
//   MAX(TGFCUS.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)
//   onde DTATUAL <= d
//
// VALIDADO em 29/11/2026: 180 comparações (20 produtos x 3 datas x 3
// empresas), 180 idênticas, diferença < 0,005 contra a função.
//
// Então basta guardar TGFCUS — que JÁ tem a data (DTATUAL) e o custo sem ICMS
// (CUSSEMICM) — e fazer o mesmo cálculo em SQL na hora da leitura.
// Uma linha por (produto, empresa, data): permite CMV exato em QUALQUER data.
//
// O QUE ESTA TABELA NÃO É
// -----------------------
// Não é a fonte da verdade — o ERP é. É uma cópia do histórico de custo para
// o PGE poder calcular sem pagar 1,8 s por chamada. Se o ERP mudar um custo
// retroativamente, só a próxima carga reflete.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_custo')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_custo', type: 'base' })

    col.fields.add(new NumberField({ name: 'codprod', required: true }))
    col.fields.add(new NumberField({ name: 'codemp', required: true }))
    // data de referência do custo (DTATUAL no ERP), formato AAAA-MM-DD
    col.fields.add(new TextField({ name: 'data_ref', required: true, max: 10 }))
    col.fields.add(new NumberField({ name: 'cussemicm', required: false }))
    col.fields.add(new NumberField({ name: 'cusmed', required: false }))
    col.fields.add(new NumberField({ name: 'qtdneg', required: false }))
    col.fields.add(new TextField({ name: 'descrprod', required: false, max: 200 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // leitura para autenticado (a tela precisa); escrita só Admin
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'

    col.indexes = [
      // a chave que a leitura usa: produto + empresa + data
      'CREATE UNIQUE INDEX idx_cfc_chave ON casafruti_custo (codprod, codemp, data_ref)',
      'CREATE INDEX idx_cfc_emp_data ON casafruti_custo (codemp, data_ref)',
      'CREATE INDEX idx_cfc_prod ON casafruti_custo (codprod)',
    ]

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('casafruti_custo'))
    } catch (_) {
      /* já não existe */
    }
  },
)
