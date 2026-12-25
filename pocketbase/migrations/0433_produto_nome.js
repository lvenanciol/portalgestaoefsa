/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// NOME DO PRODUTO — CASAFRUTI (25/12/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O dono, item d da TAREFA NOTIFY: "Exibir 'descrição do produto' à direita do
// 'código' para códigos que estão vazios (print anexo)".
//
// As duas fontes locais de nome NÃO cobrem o caso:
//   · `casafruti_produto_metricas.produto` só tem quem VENDEU no período —
//     medido: 13 de 97 produtos dos saltos tinham nome ali;
//   · `casafruti_custo.descrprod` existe, mas está VAZIA em 0 de 1.227.411
//     linhas (medido 25/12) — a carga da edge nunca preencheu.
//
// E justamente os produtos com problema são os que NÃO venderam (qtd 0), então
// a tabela de métricas é a que menos serve. O nome vive no ERP, em TGFPRO.
//
// Decisão: copiar TGFPRO para cá. São ~15 mil linhas e ~640 KB de texto — cabe
// folgado, e a rota de e-mail deixa de depender de uma consulta ao ERP para
// montar o corpo (que hoje roda no cron das 08:20 e tem orçamento curto).
//
// O QUE ELA NÃO É
// ---------------
// Não é a fonte da verdade — o ERP é. É cache de descrição, atualizado pela
// própria rota de alerta quando ela fala com o ERP de qualquer forma.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_produto_nome')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_produto_nome', type: 'base' })

    col.fields.add(new NumberField({ name: 'codprod', required: true }))
    col.fields.add(new TextField({ name: 'descrprod', required: false, max: 200 }))
    // de onde veio o nome: 'TGFPRO' (ERP) ou 'metricas' (fallback local)
    col.fields.add(new TextField({ name: 'origem', required: false, max: 24 }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // um registro por produto — a carga faz upsert por esta chave
    col.indexes = [
      'CREATE UNIQUE INDEX idx_casafruti_produto_nome ON casafruti_produto_nome (codprod)',
    ]

    // leitura autenticada; escrita só superuser (a carga)
    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    col.createRule = null
    col.updateRule = null
    col.deleteRule = null

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_produto_nome')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
