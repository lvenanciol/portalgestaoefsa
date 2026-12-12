/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0220 — TIPO DE LOJA (NSS / SSS) — 12/12/2026
// ============================================================================
//
// ITEM (a) DO DONO:
//   "Incluir filtro popover chamado 'tipo loja' à direita do filtro 'período'
//    que deve listar opções 'NSS', 'SSS' e 'TODAS' onde:
//      NSS  = lojas não existentes no ano anterior, marcadas
//             TGFPAR.AD_LOJANOVA = 'S'
//      SSS  = lojas existentes no ano anterior, marcadas
//             TGFPAR.AD_LOJANOVA = 'N'
//      TODAS = as duas juntas"
//
// POR QUE UMA TABELA LOCAL
// ------------------------
// O filtro precisa valer para os níveis 1, 2 e 3 do card Faturamento. O nível
// 3 lê `casafruti_produto_metricas`, que guarda `codemp` mas não conhece
// `AD_LOJANOVA` (esse campo vive no ERP, em TGFPAR, ligado por TSIEMP.CODPARC).
//
// Consultar o ERP a cada abertura da tela custaria 2-4 s e cairia no gateway.
// Aqui o vínculo é materializado uma vez (pela carga abaixo) e a rota só lê
// 13 linhas.
//
// MEDIDO NO ERP em 12/12/2026 (base Casafruti):
//   · 15 parceiros com AD_LOJANOVA = 'S' — todas lojas/bandeiras novas
//     (CASAFRUTI CONDE DE BONFIM, 55-CR-CBF, 56-ST-SPA, 57-ST-BDJ, 60-EB-MLR,
//      73-EB-PCT, 75-EB-NVB, 76-ATV-ATL, 77-EB-SNT, 82-EB-MTP, 83-EB-JCB,
//      84-ST-MRT, 85-EB-CGD, 86-ATV-FND, EB-PRM PLUS)
//   · 22.909 parceiros com 'N'
//
// A TABELA NÃO É FONTE DE VERDADE: é espelho. O ERP manda; se uma loja virar
// SSS, refaça a carga (a rota aceita `?tipoloja_carga=1`).
// ============================================================================
migrate(
  (app) => {
    let existe = false
    try {
      app.findCollectionByNameOrId('casafruti_loja_tipo')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log('[loja_tipo] coleção já existe')
      return
    }

    const col = new Collection({
      name: 'casafruti_loja_tipo',
      type: 'base',
      // leitura para qualquer usuário autenticado: é dado de referência,
      // não sensível (nome de loja + flag NSS/SSS)
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'codemp', type: 'number', required: true, onlyInt: true },
        { name: 'loja', type: 'text', required: false, max: 120 },
        { name: 'codparc', type: 'number', required: false, onlyInt: true },
        {
          name: 'loja_nova',
          type: 'bool',
          required: false,
          // true  = NSS (não existia no ano anterior)
          // false = SSS (existia)
        },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_loja_tipo_codemp ON casafruti_loja_tipo (codemp)'],
    })

    app.save(col)
    console.log('[loja_tipo] coleção criada')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_loja_tipo')
      app.delete(col)
      console.log('[loja_tipo] removida no rollback')
    } catch (_) {}
  },
)
