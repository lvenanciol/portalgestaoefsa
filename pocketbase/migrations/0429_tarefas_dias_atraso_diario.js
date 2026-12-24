/// <reference path="../pb_data/types.d.ts" />

/**
 * RECÁLCULO DE `dias_atraso` — CORREÇÃO IMEDIATA — 23/12/2026
 * ==========================================================
 * O DEFEITO (medido em 23/12/2026)
 * --------------------------------
 * Duas tarefas apareceram vencidas com `dias_atraso = 0`:
 *   · "Apresentar sistemas de monitoramento..." — prazo 22/12, `pendente`;
 *   · "Câmeras do novo estacionamento" — prazo 20/11, `em_andamento`.
 *
 * CAUSA RAIZ: `dias_atraso` só é escrito em `onRecordUpdateRequest`
 * (`tarefas_auditoria.js`, L23-40). Quem não é editado nunca mais tem o campo
 * recalculado — o valor congela na criação ou na última edição. Tarefa criada
 * já vencida nasce com 0 e fica em 0 para sempre.
 *
 * CONSEQUÊNCIA: o alerta de atraso filtra por `dias_atraso > 0`. Campo
 * congelado em 0 = **alerta não dispara**. A tarefa vence em silêncio.
 *
 * ESTA MIGRATION
 * --------------
 * Corrige o DADO uma única vez: recalcula o campo em todas as tarefas em
 * aberto com prazo. As concluídas ficam intocadas — ali o campo é o atraso
 * histórico (prazo × concluida_em), que é informação e não estado corrente.
 *
 * O cron que mantém isso atualizado está no hook `tarefas_dias_atraso_cron.js`
 * (migration não tem `cronAdd` — medido: `ReferenceError: cronAdd is not
 * defined` quando tentei).
 *
 * FUSO: o projeto é UTC-3 e o cálculo usa datas LOCAIS de calendário
 * (meia-noite a meia-noite), não horas — então fuso não desloca o dia.
 */

migrate(
  (app) => {
    let lidas = 0
    let atualizadas = 0
    let erro = ''
    try {
      const tarefas = app.findRecordsByFilter(
        'tarefas',
        "status != 'concluida' && prazo != ''",
        'prazo',
        2000,
        0,
      )
      const agora = new Date()
      const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
      for (const rec of tarefas || []) {
        lidas++
        const prazo = String(rec.getString('prazo') || '').slice(0, 10)
        if (!prazo) continue
        const p = prazo.split('-')
        if (p.length !== 3) continue
        const diaP = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
        if (isNaN(diaP.getTime())) continue
        const dias = Math.round((hoje.getTime() - diaP.getTime()) / 86400000)
        const novo = dias > 0 ? dias : 0
        const atual = rec.getInt('dias_atraso')
        if (atual === novo) continue
        rec.set('dias_atraso', novo)
        app.save(rec)
        atualizadas++
      }
    } catch (err) {
      erro = String(err).slice(0, 180)
    }
    try {
      console.log(
        '[tarefas-atraso] migration: lidas=' +
          lidas +
          ' atualizadas=' +
          atualizadas +
          (erro ? ' ERRO=' + erro : ''),
      )
    } catch (_) {}
  },
  (app) => {
    /* rollback: nada a desfazer — o campo continua existindo, só com valor recalculado */
  },
)
