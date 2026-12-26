/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// GRUPO DO PRODUTO — CASAFRUTI (25/12/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O dono, item e da TAREFA NOTIFY: "Somente listar/considerar produtos para
// revenda e embalagens".
//
// O alerta de entrada fora do padrão listava 126 registros, e 120 deles eram
// de MANUTENCAO PREDIAL, UTENSÍLIOS DIVERSOS, Alimentação de colaboradores e
// MATERIAL DE ESCRITÓRIO — despesa e ativo imobilizado, não mercadoria. Ele
// está certo: isso poluía o aviso e escondia o que importa.
//
// Para separar "revenda" de "despesa" é preciso o GRUPO do produto, e a
// árvore de grupos vive no ERP:
//   TGFPRO.CODGRUPOPROD -> TGFGRU (DESCRGRUPO) -> TGFGRU.CODGRUPAI (o pai)
//
// Medido no ERP: 15.159 produtos, 135 grupos, 16 de topo.
// A árvore real da Casafruti:
//   REVENDA  10.000 HORTIFRUTI · 20.000 PRÁTICOS · 30.000 JARDIM ·
//            40.000 LANCHONETE · 50.000 PADARIA · 60.000 PAS CONGELADOS ·
//            70.000 PAS REFRIGERADOS · 80.000 ROTISSERIA · 100.000 AÇOUGUE ·
//            110.000 MERCEARIA · 120.000 NAO ALIMENTAR
//   EMBALAGEM 130.200 EMBALAGENS DE PRODUÇÃO · 150.200 EMBALAGENS DE CONSUMO
//            150.300 DESCARTAVEIS · 120.200 DESCARTAVEIS
//   FORA     140.000 SERVICOS · 150.000 DEPESAS · 160.000 ATIVO FIXO ·
//            130.100 INSUMOS E MATERIA PRIMA · sem grupo
//
// POR QUE CACHEAR
// O cron do alerta roda às 08:20 com orçamento curto e a varredura já custa
// 12,3 s. Uma consulta ao ERP por produto estouraria. Aqui são 15 mil linhas
// lidas em milissegundos.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_produto_grupo')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_produto_grupo', type: 'base' })

    col.fields.add(new NumberField({ name: 'codprod', required: true }))
    // grupo folha (TGFPRO.CODGRUPOPROD)
    col.fields.add(new NumberField({ name: 'codgrupo', required: false }))
    col.fields.add(new TextField({ name: 'grupo', required: false, max: 120 }))
    // grupo pai (TGFGRU.CODGRUPAI) — é ele que diz se é revenda ou despesa
    col.fields.add(new NumberField({ name: 'codgrupai', required: false }))
    col.fields.add(new TextField({ name: 'grupo_pai', required: false, max: 120 }))
    // 'revenda' | 'embalagem' | 'fora' — já calculado na carga
    col.fields.add(new TextField({ name: 'classe', required: false, max: 16 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.indexes = [
      'CREATE UNIQUE INDEX idx_casafruti_produto_grupo ON casafruti_produto_grupo (codprod)',
    ]

    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    col.createRule = null
    col.updateRule = null
    col.deleteRule = null

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_produto_grupo')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
