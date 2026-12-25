/**
 * CUSTO CORRIGIDO — OVERRIDE LOCAL DO CUSTO POR PRODUTO/EMPRESA (25/12/2026)
 * =========================================================================
 * O DONO (TAREFA CFAT b):
 *   "o app PGE deve atualizar imediatamente por meio da API Sankhya Casafruti
 *    na TGFCUS.CUSSEMICM e TGFCUS.CUSREP, o custo do produto na empresa, na
 *    data da venda que esta sem custo. Caso nao exista na tgfcus a chave
 *    data/empresa/produto, inserir novo registro com o novo custo escolhido."
 *
 * POR QUE UMA COLECAO LOCAL ANTES DO ERP (opcao C, acordada com o dono)
 * --------------------------------------------------------------------
 * A escrita no Sankhya NAO e' possivel hoje por dois bloqueios medidos:
 *   1) o proxy do PGE expoe UM servico e ele e' de leitura: qualquer UPDATE/
 *      INSERT via `DbExplorerSP.executeQuery` volta CORE_E03690 — "Permitido
 *      apenas a execucao de consultas";
 *   2) a edge repassa `serviceName` fixo (toda resposta volta como
 *      DbExplorerSP.executeQuery), entao nao da' para trocar pelo servico de
 *      escrita.
 *
 * Enquanto isso, o custo corrigido vive AQUI. O PGE le esta colecao com
 * PRIORIDADE sobre `casafruti_custo` e sobre a funcao do ERP — ou seja, a
 * correcao vale imediatamente em todas as telas — e cada linha fica marcada
 * como `pendente` ate' o lote de sincronizacao rodar.
 *
 * RISCOS CONTROLADOS
 *   · nada muda no ERP sem o botao "Sincronizar";
 *   · toda alteracao tem autor e data (`criado_por`, `criado_em`);
 *   · a sincronizacao guarda o valor ANTERIOR (`valor_anterior`) para poder
 *     ser revertida;
 *   · `status` tem quatro estados e nenhum deles apaga o registro.
 */

migrate(
  (app) => {
    const existe = (() => {
      try {
        app.findCollectionByNameOrId('casafruti_custo_override')
        return true
      } catch (_) {
        return false
      }
    })()
    if (existe) return

    const col = new Collection({
      name: 'casafruti_custo_override',
      type: 'base',
      // Só admin/superuser escreve; leitura autenticada (as telas leem).
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })

    /** empresa (CODEMP) — obrigatório */
    col.fields.add(new NumberField({ name: 'codemp', required: true, min: 1 }))
    /** produto (CODPROD) — obrigatório */
    col.fields.add(new NumberField({ name: 'codprod', required: true, min: 1 }))
    /** descrição, para a tela não depender de outra consulta */
    col.fields.add(new TextField({ name: 'produto', max: 200 }))
    /**
     * DATA DA VENDA SEM CUSTO — é a `DTATUAL` que a linha de TGFCUS vai
     * receber. Vem da última venda do produto naquela empresa (item b).
     */
    col.fields.add(new DateField({ name: 'data_ref', required: true }))
    /** custo escolhido — vai para CUSSEMICM e CUSREP */
    col.fields.add(new NumberField({ name: 'custo_novo', required: true }))
    /** origem da escolha: 'cd' | 'frequente' | 'manual' */
    col.fields.add(
      new SelectField({ name: 'origem', maxSelect: 1, values: ['cd', 'frequente', 'manual'] }),
    )
    /** custo que o produto tinha antes (para reverter) */
    col.fields.add(new NumberField({ name: 'valor_anterior' }))
    /** 'pendente' | 'sincronizado' | 'erro' | 'revertido' */
    col.fields.add(
      new SelectField({
        name: 'status',
        maxSelect: 1,
        values: ['pendente', 'sincronizado', 'erro', 'revertido'],
      }),
    )
    col.fields.add(new TextField({ name: 'erro_msg', max: 500 }))
    col.fields.add(new TextField({ name: 'criado_por', max: 200 }))
    col.fields.add(new DateField({ name: 'sincronizado_em' }))
    /**
     * UMA LINHA POR (empresa, produto, data) — a MESMA chave de TGFCUS.
     * Sem isso duas correções para o mesmo produto brigariam entre si e não
     * se saberia qual valor subir no lote.
     */
    col.addIndex('idx_custo_override_unico', true, 'codemp, codprod, data_ref')
    col.addIndex('idx_custo_override_status', false, 'status')

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_custo_override')
      app.delete(col)
    } catch (_) {
      /* já não existe */
    }
  },
)
