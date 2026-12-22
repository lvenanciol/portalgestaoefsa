/// <reference path="../pb_data/types.d.ts" />
/**
 * TRILHA DA APROVAÇÃO PARCIAL — 22/12/2026
 * ========================================
 * DEFEITO MEDIDO NO LOG DE PRODUÇÃO:
 *
 *   [cotacoes/decidir-item] trilha falhou:
 *   GoError: tipo: Invalid value aprovacao_item.
 *
 * A rota `decidir-item` grava a trilha em `cotacoes_eventos` com
 * `tipo = 'aprovacao_item'`. O SELECT fechado de `cotacoes_eventos.tipo`
 * (migration 088_cotacoes_fundacao) tem 12 valores e nenhum serve para a
 * decisão POR ITEM: `aprovacao` e `reprovacao` são do TODO da cotação.
 *
 * CONSEQUÊNCIA MEDIDA: o `catch` engolia o erro e só logava. A tela dizia
 * "aprovado", o item mudava, e a TRILHA não registrava nada. Quem auditou
 * depois não encontrou quem aprovou o quê, nem o motivo — justamente a
 * informação que a aprovação parcial existe para guardar.
 *
 * ATENÇÃO (erro meu na primeira versão desta migration): eu apontei para
 * `notificacoes.tipo`, que é outra coleção e outra rota. O valor recusado é
 * de `cotacoes_eventos`.
 *
 * CORREÇÃO: acrescenta os valores SEM remover nenhum existente (remover
 * invalidaria os registros antigos na leitura).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cotacoes_eventos')
    let campo = null
    const lista = col.fields || []
    for (let i = 0; i < lista.length; i++) {
      if (String(lista[i].name) === 'tipo') campo = lista[i]
    }
    if (!campo) {
      console.log('[cotacoes_eventos] campo tipo nao encontrado')
      return
    }
    const atuais = campo.values || []
    /**
     * `aprovacao_item`      = decisão por item (decidir-item)
     * `reabertura_item`     = item devolvido para pendente
     * `sincronizacao_valor` = realinhamento automático do valor_estimado
     *                         (rota manual e cron diário)
     */
    const novos = ['aprovacao_item', 'reabertura_item', 'sincronizacao_valor']
    let mudou = false
    for (let k = 0; k < novos.length; k++) {
      if (atuais.indexOf(novos[k]) < 0) {
        atuais.push(novos[k])
        mudou = true
      }
    }
    if (!mudou) {
      console.log('[cotacoes_eventos] tipo ja aceita todos os valores')
      return
    }
    campo.values = atuais
    app.save(col)
    console.log('[cotacoes_eventos] tipo agora aceita: ' + atuais.join(', '))
  },
  (app) => {
    console.log('[cotacoes_eventos] rollback nao remove tipos (invalidaria registros)')
  },
)
