/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0203 — TIPOS DE NOTIFICAÇÃO DE COTAÇÃO (11/12/2026)
// ============================================================================
//
// POR QUE EXISTE:
// o hook de notificação de cotações falhou no sino com o erro exato:
//
//   [cotacoes_notif] sino falhou: GoError: tipo: Invalid value cotacao.
//
// A coleção `notificacoes` tem `tipo` como SELECT FECHADO, e os valores
// existentes eram só os de tarefa (`tarefa_triagem`, `tarefa_atribuicao`,
// `tarefa_status`) e `sistema`. Gravar `cotacao` foi recusado pelo schema —
// o e-mail saiu (fila), mas o sino não.
//
// Esta migração AMPLIA a lista, preservando todos os valores atuais:
//   · cotacao          — criação / mudança de status / prazo
//   · cotacao_prazo    — alerta D-3, D-1 e no dia
//   · cotacao_aprovacao— reservado para a decisão de aprovação
//
// NÃO remove nenhum valor existente: uma migração que encolhe a lista derruba
// registros antigos com erro de validação na leitura.
// ============================================================================
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('notificacoes')

    let campo = null
    for (let i = 0; i < col.fields.length; i++) {
      if (col.fields[i].name === 'tipo') campo = col.fields[i]
    }
    if (!campo) {
      console.log('[notificacoes] campo tipo não encontrado — nada a fazer')
      return
    }

    const atuais = campo.values || []
    const novos = ['cotacao', 'cotacao_prazo', 'cotacao_aprovacao']
    let mudou = false

    for (const v of novos) {
      if (atuais.indexOf(v) < 0) {
        atuais.push(v)
        mudou = true
      }
    }

    if (!mudou) {
      console.log('[notificacoes] tipo já aceita os valores de cotação')
      return
    }

    campo.values = atuais
    app.save(col)
    console.log('[notificacoes] tipo agora aceita: ' + atuais.join(', '))
  },
  (app) => {
    // rollback: mantém os valores (removê-los invalidaria registros já criados)
    console.log('[notificacoes] rollback não remove os tipos de cotação')
  },
)
