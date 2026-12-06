/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — SALDO DE ESTOQUE POR PERÍODO — 06/12/2026
 * ====================================================
 * O DONO: "faça o custo de todas as telas vir de `casafruti_custo`... para
 * sobrar uma origem só".
 *
 * O PROBLEMA MEDIDO
 * -----------------
 * As telas de Estoque/Inventário chamam `CFSA_GET_CUS_MED_SEM_ICMS` DENTRO do
 * SQL, produto a produto, porque não há como juntar `TGFCTE` (Oracle) com
 * `casafruti_custo` (Postgres) numa consulta.
 *
 * Custo disso, medido hoje:
 *   · mês sozinho ................ 22,7 s (HTTP 200, R$ 14,87 Mi)
 *   · cada período extra ........ ~110 s
 *   · três períodos ............. > 330 s → HTTP 504, card zera
 *
 * Foi por isso que M.A e A.A ficaram "—" durante dias.
 *
 * TENTATIVA QUE NÃO FUNCIONOU (registrada para não repetir)
 * ---------------------------------------------------------
 * Ler `casafruti_custo` em JS no lugar da função: a loja tem ~4.700 produtos
 * e o custo vive em ~80 mil linhas por loja/ano. Em 17 lojas estoura 120 s;
 * limitando páginas, o total caiu 69% (R$ 3,49 Mi × R$ 11,24 Mi).
 *
 * A SOLUÇÃO — ESTA TABELA
 * -----------------------
 * Guardar o SALDO já valorizado, por (empresa, período, produto). A carga roda
 * pelo cron, fora do caminho da tela; a tela passa a ler aqui.
 *
 * Assim o custo de Estoque/Inventário/M.A/A.A vem da MESMA origem de custo que
 * o CMV (`casafruti_custo`, cujo dado nasce em CFSA_GET_CUS_MED_SEM_ICMS), e
 * sobra UMA régua para toda a Gestão Casafruti.
 */

migrate(
  (app) => {
    const colecao = new Collection({
      type: 'base',
      name: 'casafruti_estoque_periodo',
      /**
       * Regra de acesso: qualquer usuário autenticado LÊ (a tela precisa);
       * só a carga (superusuário) ESCREVE.
       */
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'codemp',
          type: 'number',
          required: true,
          min: 0,
        },
        {
          name: 'periodo',
          type: 'text',
          required: true,
          max: 6,
        },
        {
          name: 'data_ref',
          type: 'text',
          required: true,
          max: 10,
        },
        {
          name: 'codprod',
          type: 'number',
          required: true,
          min: 0,
        },
        {
          name: 'descricao',
          type: 'text',
          max: 200,
        },
        {
          name: 'codgrupo',
          type: 'number',
          min: 0,
        },
        {
          name: 'codgrupai',
          type: 'number',
          min: 0,
        },
        {
          name: 'qtd',
          type: 'number',
        },
        {
          name: 'custo',
          type: 'number',
        },
        {
          name: 'valor',
          type: 'number',
        },
        {
          name: 'sequencia',
          type: 'number',
          min: 0,
        },
        {
          name: 'tipo_estoque',
          type: 'text',
          max: 20,
        },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cfsa_est_periodo_unico ON casafruti_estoque_periodo (codemp, periodo, codprod)',
        'CREATE INDEX idx_cfsa_est_periodo_busca ON casafruti_estoque_periodo (periodo, codemp)',
      ],
    })
    app.save(colecao)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_periodo')
      app.delete(col)
    } catch (_) {
      // já não existe
    }
  },
)
