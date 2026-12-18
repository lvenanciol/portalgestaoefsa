/**
 * EST. ANTES E EST. DEPOIS NA MESMA TABELA — 18/12/2026
 * =====================================================
 * TAREFA ESTOQUE do dono: "os níveis N1..N4 do card estoques devem exibir a
 * quantidade e os valores de EST. DEPOIS quando a flag 'usar saldo atual'
 * estiver desmarcada, pois hoje está considerando EST. ANTES".
 *
 * POR QUE ESTA MIGRATION EXISTE
 * -----------------------------
 * `0181_estoque_periodo.js` criou:
 *
 *   CREATE UNIQUE INDEX idx_cfsa_est_periodo_unico
 *     ON casafruti_estoque_periodo (codemp, periodo, codprod)
 *
 * Repare que `sequencia` NÃO entra na chave. Enquanto a carga gravava uma
 * linha por produto (`sequencia = 1` fixo), isso bastava. Agora ela grava
 * DUAS — sequência 1 (EST. ANTES) e 2 (EST. DEPOIS) — e a segunda é recusada:
 *
 *   GoError: codemp: Value must be unique; codprod: Value must be unique
 *
 * MEDIDO ao recarregar a loja 1: `gravados: 734` de 1.467 linhas, e o resto
 * recusado pelo índice. Sem esta migration a carga fica pela metade.
 *
 * O QUE ELA FAZ
 * -------------
 * Recria o índice incluindo `sequencia`. Nada mais é tocado: nenhum campo,
 * nenhuma outra coleção, nenhuma linha apagada.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_estoque_periodo')
    /**
     * REMOVE SÓ O ÍNDICE ANTIGO e cria o novo. `col.indexes` é a lista
     * completa: filtro fora o que tem o nome antigo e empurro o novo.
     */
    col.indexes = (col.indexes || []).filter(
      (i) => String(i).indexOf('idx_cfsa_est_periodo_unico') < 0,
    )
    col.indexes = col.indexes.concat([
      'CREATE UNIQUE INDEX idx_cfsa_est_periodo_unico ON casafruti_estoque_periodo (codemp, periodo, codprod, sequencia)',
    ])
    app.save(col)
  },
  (app) => {
    /**
     * ROLLBACK — volta ao índice de 3 colunas.
     * Só é seguro se não houver duas sequências para o mesmo produto. Se
     * houver, o rollback falha e o certo é limpar as linhas de sequência 2
     * antes (elas não existiam até esta migration).
     */
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_periodo')
      col.indexes = (col.indexes || []).filter(
        (i) => String(i).indexOf('idx_cfsa_est_periodo_unico') < 0,
      )
      col.indexes = col.indexes.concat([
        'CREATE UNIQUE INDEX idx_cfsa_est_periodo_unico ON casafruti_estoque_periodo (codemp, periodo, codprod)',
      ])
      app.save(col)
    } catch (_) {
      /* sem a coleção: nada a desfazer */
    }
  },
)
