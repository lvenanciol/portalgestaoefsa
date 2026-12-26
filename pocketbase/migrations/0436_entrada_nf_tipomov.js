/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TIPMOV NA ENTRADA DE NF — CASAFRUTI (25/12/2026)
//
// TAREFA NOTIFY a do dono: "Como existe atualização de custo sem vir de NF de
// Entrada e sem qtd no item da NF? Não faz sentido! Verifique e corrija".
//
// Medido nos 98 avisos de dez/2026: 86 NÃO tinham nenhuma entrada de
// mercadoria. A tabela `casafruti_entrada_nf` foi criada lendo só `TIPMOV='C'`
// (compra), então a análise não conseguia distinguir:
//   C = compra            -> entrada de mercadoria, carrega custo
//   P = produção          -> entrada de mercadoria (padaria/rotisseria)
//   E = entrada           -> devolução/ajuste de entrada
//   O = pedido            -> NÃO é nota fiscal, não carrega custo
//   F = faturamento       -> saída
//   V = venda             -> saída
//   D = devolução         -> saída
//
// Com a coluna, o alerta pode exigir entrada de verdade e a carga passa a
// gravar também C, P e E.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
    if (!col) return
    /**
     * ATENÇÃO: `col.fields.getByName()` NÃO lança quando o campo não existe —
     * devolve undefined. O guard com try/catch dava `return` silencioso e a
     * coluna nunca era criada, com a migration marcada `applied`. Medido em
     * 25/12: campos = [id, periodo, codemp, codprod, data_ref, qtd, vlrtot,
     * codtipoper, nunotas, created, updated] — sem tipomov.
     *
     * Agora confiro o RESULTADO da busca e sigo com a criação quando não achar.
     */
    let existe = false
    try {
      existe = !!col.fields.getByName('tipomov')
    } catch (_) {
      existe = false
    }
    if (existe) return
    col.fields.add(new TextField({ name: 'tipomov', required: false, max: 2 }))
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
      if (!col) return
      col.fields.removeByName('tipomov')
      app.save(col)
    } catch (_) {}
  },
)
