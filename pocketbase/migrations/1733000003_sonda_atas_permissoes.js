/// <reference path="../pb_data/types.d.ts" />

/**
 * 1733000003 — SONDA DE LEITURA (não altera nada)
 *
 * Contexto: as coleções `atas`, `atas_reunioes` e `documentos` são três
 * entidades separadas, mas o mapa de permissões do api_gate.js as tratava
 * com donos sobrepostos:
 *
 *   atas            -> ['documentos-importacoes', 'atas-reunioes']
 *   atas_reunioes   -> ['atas-reunioes', 'documentos-importacoes']
 *   (escrita)       -> ['atas-reunioes', 'atas']
 *
 * Resultado: quem tinha QUALQUER um dos dois módulos alcançava as duas
 * coleções — as permissões deixavam de ser independentes.
 *
 * Antes de separar, esta sonda mede QUEM será afetado: para cada grupo, diz
 * se ele tem a tela `atas` e a tela `documentos` liberadas na matriz
 * (botoes) e se possui concessão explícita dos módulos. Só escreve no log;
 * o down é vazio porque nada foi gravado.
 */
migrate(
  (app) => {
    let grupos = []
    try {
      grupos = app.findRecordsByFilter('grupos_permissao', '', 'nome', 200, 0)
    } catch (_) {
      grupos = []
    }

    console.log('[sonda-atas] grupos encontrados=' + grupos.length)

    for (let i = 0; i < grupos.length; i++) {
      const g = grupos[i]
      const nome = String(g.getString('nome')).trim()
      let perm = null
      try {
        const raw = g.getString('permissoes')
        perm = raw ? JSON.parse(raw) : null
      } catch (_) {
        perm = null
      }

      const temBotoes = !!(perm && typeof perm === 'object' && perm['botoes'])
      const botoes = temBotoes ? perm['botoes'] : {}

      function revogado(tela) {
        if (!Array.isArray(botoes[tela])) return 'sem-linha'
        const lista = botoes[tela].map(String)
        const offTodas = lista.indexOf('crud_' + tela + '_todas:off') >= 0
        const offVer = lista.indexOf('crud_' + tela + '_ver:off') >= 0
        if (offTodas) return 'REVOGADO(todas)'
        if (offVer) return 'REVOGADO(ver)'
        return 'liberado'
      }

      const modAtasReunioes = !!(perm && perm['atas-reunioes'])
      const modDocs = !!(perm && perm['documentos-importacoes'])

      console.log(
        '[sonda-atas] grupo="' +
          nome +
          '" matriz=' +
          (temBotoes ? 'sim' : 'nao') +
          ' tela_atas=' +
          revogado('atas') +
          ' tela_documentos=' +
          revogado('documentos') +
          ' mod_atas-reunioes=' +
          (modAtasReunioes ? 'sim' : 'nao') +
          ' mod_documentos-importacoes=' +
          (modDocs ? 'sim' : 'nao'),
      )
    }

    // Quantos registros existem em cada coleção — confirma o que está em uso.
    for (const col of ['atas', 'atas_reunioes', 'documentos']) {
      let n = 0
      try {
        n = app.countRecords(col)
      } catch (_) {
        n = -1
      }
      console.log('[sonda-atas] colecao=' + col + ' registros=' + n)
    }
  },
  (app) => {
    // Nada foi gravado: down vazio de propósito.
  },
)
