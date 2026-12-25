/// <reference path="../pb_data/types.d.ts" />

/**
 * NOME ABREVIADO DA LOJA/EMPRESA — 25/12/2026
 * ===========================================
 * O DONO:
 *   "a) incluir/buscar no Sankhya: CNPJ, NOME FANTASIA e criar campo
 *       'abreviado' para definir manualmente nome abreviado da loja/empresa"
 *
 *   "a) A coluna 'EMPRESA SEM CUSTO' exibida na tela gerada após clicar em
 *       'corrigir custo' deve exibir o mesmo nome do campo 'ABREVIADO' na tela
 *       'cadastro lojas'"
 *
 *   "a2) O campo 'lojas sem custo' na tela 'itens sem custo' deve exibir o
 *       nome da loja na coluna 'abreviado'"
 *
 * POR QUE UMA COLEÇÃO PRÓPRIA (e não um campo em casafruti_loja_tipo)
 * -------------------------------------------------------------------
 * O campo vale para as DUAS empresas e para as quatro bandeiras: Casafruti,
 * Carone, Extrabom e Distribuição. `casafruti_loja_tipo` só cobre a Casafruti
 * — gravar lá deixaria Carone/Extrabom/Distribuição sem nome abreviado, e o
 * dono pediu o campo na tela de cadastro de lojas, que é das duas bases.
 *
 * A CHAVE É (empresa, bandeira, codigo):
 *   empresa  = 'casafruti' | 'extrafruti'
 *   bandeira = 'CASAFRUTI' | 'CARONE' | 'EXTRABOM' | 'DISTRIBUIÇÃO'
 *   codigo   = CODEMP (Casafruti) ou CODPARC (extrafruti)
 *
 * O mesmo CODPARC pode aparecer em duas bandeiras (ex.: 62 = 04-CR - ITP);
 * por isso a bandeira entra na chave. Sem ela, abreviar a loja em Carone
 * renomearia a mesma loja em Distribuição.
 *
 * NÃO é o cadastro do ERP: é APELIDO do PGE. O ERP manda no CNPJ e no nome
 * fantasia; o abreviado é escolha do dono e nunca volta para o Sankhya.
 */
migrate(
  (app) => {
    let existe = false
    try {
      app.findCollectionByNameOrId('loja_abreviado')
      existe = true
    } catch (_) {}

    if (existe) {
      console.log('[0432] loja_abreviado já existe')
      return
    }

    const col = new Collection({
      name: 'loja_abreviado',
      type: 'base',
      /**
       * Leitura para qualquer autenticado: é apelido de exibição, lido por
       * todas as telas (card Faturamento, painel sem custo, corrigir custo).
       * Escrita restrita ao admin — quem define o apelido é o dono, e a
       * gravação passa pela rota `/backend/v1/cadastros/loja-abreviado`.
       */
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'empresa', type: 'text', required: true, max: 20 },
        { name: 'bandeira', type: 'text', required: true, max: 20 },
        { name: 'codigo', type: 'number', required: true, onlyInt: true },
        { name: 'nome_sankhya', type: 'text', max: 200 },
        { name: 'abreviado', type: 'text', required: true, max: 40 },
        { name: 'atualizado_por', type: 'text', max: 120 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_loja_abrev_unico ON loja_abreviado (empresa, bandeira, codigo)',
        'CREATE INDEX idx_loja_abrev_busca ON loja_abreviado (empresa, codigo)',
      ],
    })

    app.save(col)
    console.log('[0432] loja_abreviado criada')
  },
  (app) => {
    try {
      const c = app.findCollectionByNameOrId('loja_abreviado')
      if (c) app.delete(c)
    } catch (_) {}
  },
)
