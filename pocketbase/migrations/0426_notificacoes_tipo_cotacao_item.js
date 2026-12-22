/// <reference path="../pb_data/types.d.ts" />
/**
 * SINO DE COTAÇÃO — item h do dono, 22/12/2026
 * =============================================
 * O DONO: "resolver sino não grava: notificacoes com 0 registros".
 *
 * CAUSA RAIZ MEDIDA (duas camadas, nesta ordem):
 *
 * 1. `cotacoes_decisao.js` enfileirava E-MAIL e nunca criava o registro de
 *    sino. O único caminho que gravava em `notificacoes` era o aviso de
 *    PRAZO — e ele depende do cron e de a cotação não ter sido avisada antes.
 *    Resultado: coleção com 0 registros.
 *
 * 2. E, quando o sino passou a ser gravado, o schema RECUSOU:
 *      GoError: tipo: Invalid value cotacao_item
 *    `notificacoes.tipo` é SELECT FECHADO. A migration 0203 ampliou para
 *    `cotacao`, `cotacao_prazo` e `cotacao_aprovacao` — mas não previu a
 *    decisão POR ITEM, criada agora.
 *
 * Esta migração acrescenta os valores novos SEM remover nenhum existente
 * (remover derrubaria registros antigos com erro de validação na leitura).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('notificacoes')
    let campo = null
    const lista = col.fields || []
    for (let i = 0; i < lista.length; i++) {
      if (String(lista[i].name) === 'tipo') campo = lista[i]
    }
    if (!campo) {
      console.log('[notificacoes] campo tipo nao encontrado')
      return
    }
    const atuais = campo.values || []
    const novos = ['cotacao_item', 'cotacao_decisao', 'cotacao_convite']
    let mudou = false
    for (const v of novos) {
      if (atuais.indexOf(v) < 0) {
        atuais.push(v)
        mudou = true
      }
    }
    if (!mudou) {
      console.log('[notificacoes] tipo ja aceita os valores novos')
      return
    }
    campo.values = atuais
    app.save(col)
    console.log('[notificacoes] tipo agora aceita: ' + atuais.join(', '))
  },
  (app) => {
    console.log('[notificacoes] rollback nao remove tipos (invalidaria registros)')
  },
)
