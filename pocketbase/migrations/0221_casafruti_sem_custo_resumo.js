/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0221 — RESUMO DE CUSTO POR GRUPO — 12/12/2026
// ============================================================================
//
// ITEM (g) DO DONO: "melhorar performance para obter carregamento mais rápido
// das telas exibidas nos níveis 1, 2 e 3".
//
// ---------------------------------------------------------------------------
// O PROBLEMA MEDIDO
// ---------------------------------------------------------------------------
// A abertura do card Faturamento levava 7,2 s. A causa: para saber quantos
// produtos de cada grupo estão SEM CUSTO, a rota varria
// `casafruti_produto_metricas` INTEIRA (54.476 linhas em nov/26) via 30-55
// páginas HTTP de 1.000 registros — a cada clique.
//
// Tentei trocar por `$app.findRecordsByFilter` e PIOROU para 18,7 s (monta um
// Record Go por linha). Revertido.
//
// A saída é pré-agregar: a carga grava aquí o número POR GRUPO, e a tela lê
// ~50 linhas em vez de 54 mil.
//
// ---------------------------------------------------------------------------
// O QUE ESTA TABELA GUARDA
// ---------------------------------------------------------------------------
//   · periodo   → 'AAAAMM'
//   · nivel     → 'pai' (grupo) | 'filho' (subgrupo)
//   · codgrupo  → código do grupo/subgrupo naquele nível
//   · qtd_sem_custo → quantos produtos com custo ≤ R$ 0,01
//   · qtd_produtos  → quantos produtos no total (denominador)
//   · fat_sem_custo / custo_sem_custo → somatórios do filtro "sem custo"
//   · atualizado_em → quando a carga rodou
//
// REGRA DO DONO (mantida): "sem custo" = custo ≤ R$ 0,01.
// ============================================================================
migrate(
  (app) => {
    let existe = false
    try {
      app.findCollectionByNameOrId('casafruti_sem_custo_resumo')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log('[semcusto_resumo] coleção já existe')
      return
    }

    const col = new Collection({
      name: 'casafruti_sem_custo_resumo',
      type: 'base',
      // leitura livre para autenticado: são contadores, não dado financeiro bruto
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      // só a carga grava (superuser). Ninguém escreve pela API.
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'periodo', type: 'text', required: true, max: 8 },
        { name: 'nivel', type: 'text', required: true, max: 8 },
        { name: 'codgrupo', type: 'number', required: true, onlyInt: true },
        { name: 'qtd_sem_custo', type: 'number', required: false },
        { name: 'qtd_produtos', type: 'number', required: false },
        { name: 'fat_sem_custo', type: 'number', required: false },
        { name: 'custo_sem_custo', type: 'number', required: false },
        { name: 'qtd_vendida_sem_custo', type: 'number', required: false },
        { name: 'atualizado_em', type: 'text', required: false, max: 30 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_semcusto_chave ON casafruti_sem_custo_resumo (periodo, nivel, codgrupo)',
        'CREATE INDEX idx_semcusto_busca ON casafruti_sem_custo_resumo (periodo, nivel)',
      ],
    })

    app.save(col)
    console.log('[semcusto_resumo] coleção criada')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_sem_custo_resumo')
      app.delete(col)
      console.log('[semcusto_resumo] removida no rollback')
    } catch (_) {}
  },
)
