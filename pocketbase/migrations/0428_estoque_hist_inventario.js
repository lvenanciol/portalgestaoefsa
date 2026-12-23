/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — CAMPOS DE INVENTARIO NO HISTORICO — 22/12/2026 (TAREFA INVTR a)
 * ==========================================================================
 * POR QUE ESTA MIGRATION
 * ----------------------
 * O dono pediu que a lista "todos" de cada loja mostre TODAS as colunas do N1
 * do card Inventario:
 *
 *   N1 do card : Cod · Nome · Ultimo inventario · EST. ANTES · EST. DEPOIS ·
 *                Qtd itens · Faltas · Sobras · % de quebra · Ajuste liquido
 *   lista hoje : Data · Competencia · Qtd itens · Linhas sem custo ·
 *                EST. DEPOIS · Abrir
 *
 * `casafruti_estoque_hist` guarda so `itens` e `valor` — os campos de faltas,
 * sobras e estoque antes nascem no consolidado do card, que e' uma leitura
 * diferente. Para a lista ter o mesmo conteudo do N1, a propria linha do
 * historico precisa carregar as parcelas.
 *
 * CAMPOS (todos opcionais: linha antiga continua valida e a tela mostra "—"):
 *   estoque_antes  R$ do estoque do sistema na data (seq 1 da contagem)
 *   faltas         R$ negativo (qtd_inventario < qtd_sistema)
 *   sobras         R$ positivo (qtd_inventario > qtd_sistema)
 *   ajuste_liquido faltas + sobras  (gravado, nao recalculado na tela)
 *   qtd_faltas     quantidade, nao R$ — a mesma coluna do N2/N3
 *   qtd_sobras     quantidade
 *   perc_quebra    % sobre o estoque antes, a MESMA regua do N1
 *
 * `depois` NAO entra como coluna: e' derivado (antes + faltas + sobras) e
 * gravar derivado convida a divergir quando a formula mudar. A rota calcula.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_estoque_hist')
    if (!col) {
      console.log('[0428] casafruti_estoque_hist ausente — nada a fazer')
      return
    }
    const existentes = {}
    for (const f of col.fields) existentes[f.name] = true

    const novos = [
      ['estoque_antes', { name: 'estoque_antes', type: 'number' }],
      ['faltas', { name: 'faltas', type: 'number' }],
      ['sobras', { name: 'sobras', type: 'number' }],
      ['ajuste_liquido', { name: 'ajuste_liquido', type: 'number' }],
      ['qtd_faltas', { name: 'qtd_faltas', type: 'number' }],
      ['qtd_sobras', { name: 'qtd_sobras', type: 'number' }],
      ['perc_quebra', { name: 'perc_quebra', type: 'number' }],
    ]

    let criados = 0
    for (const par of novos) {
      if (existentes[par[0]]) continue
      col.fields.add(new NumberField(par[1]))
      criados++
    }
    if (!criados) {
      console.log('[0428] campos ja existiam — nada a fazer')
      return
    }
    app.save(col)
    console.log('[0428] campos de inventario criados no historico: ' + criados)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_estoque_hist')
    if (!col) return
    const remover = [
      'estoque_antes',
      'faltas',
      'sobras',
      'ajuste_liquido',
      'qtd_faltas',
      'qtd_sobras',
      'perc_quebra',
    ]
    for (const nome of remover) {
      try {
        col.fields.removeByName(nome)
      } catch (_) {
        /* campo ja ausente */
      }
    }
    app.save(col)
  },
)
