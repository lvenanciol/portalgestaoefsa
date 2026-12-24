/// <reference path="../pb_data/types.d.ts" />

/**
 * RECÁLCULO DIÁRIO DE `dias_atraso` — 23/12/2026
 * ==============================================
 * O DÉCIMO QUE ESTE ARQUIVO CORRIGE (medido em 23/12/2026)
 * --------------------------------------------------------
 * O DONO pediu o status das tarefas dos últimos 2 dias. Duas apareceram com
 * `dias_atraso = 0` estando vencidas:
 *
 *   · "Apresentar sistemas de monitoramento..." — prazo 22/12, status
 *     `pendente`, atraso 0 no banco;
 *   · "Câmeras do novo estacionamento" — prazo 20/11, `em_andamento` — esse
 *     até mostrava 32, porque foi ALTERADO depois de vencer.
 *
 * CAUSA RAIZ: `dias_atraso` é escrito SÓ em `onRecordUpdateRequest`
 * (`tarefas_auditoria.js`, L23-40). Quem não é editado nunca mais tem o campo
 * recalculado — o valor congela no dia em que a tarefa foi criada ou na última
 * vez que alguém a tocou. Tarefa criada já vencida nasce com 0 e fica em 0.
 *
 * CONSEQUÊNCIA REAL: o alerta de atraso filtra por `dias_atraso > 0`. Se o
 * campo está congelado em 0, **o alerta não dispara** — a tarefa vence e
 * ninguém é avisado. Um campo que existe para avisar e não avisa é pior que
 * não existir.
 *
 * O QUE ESTA MIGRATION FAZ
 * ------------------------
 * Cria o cron `tarefas_recalcular_atraso` (05:10 BRT = `10 8 * * *` UTC) que:
 *   1. percorre as tarefas com `status != 'concluida'` e `prazo` preenchido;
 *   2. grava `dias_atraso = max(0, hoje − prazo)` em dias de calendário;
 *   3. só grava o que MUDOU (evita reescrever 132 registros toda noite e
 *      evita disparar os próprios hooks de auditoria à toa);
 *   4. registra no log quantas atualizou, para haver prova.
 *
 * NAS CONCLUÍDAS O CAMPO NÃO É TOCADO: ali ele carrega o atraso histórico
 * (prazo × concluida_em), que é informação, não estado corrente.
 *
 * TAMBÉM RODA UMA VEZ AGORA (`onAfterBootstrap`): a correção precisa valer
 * para as tarefas que já estão vencidas hoje, não só a partir de amanhã.
 *
 * FUSO: o projeto é UTC-3. O cálculo usa as datas LOCAIS de calendário
 * (meia-noite a meia-noite), não horas — então a conversão de fuso não
 * desloca o dia, que é o que importa aqui.
 */

migrate(
  (app) => {
    /**
     * O recálculo, inline — no JSVM uma função declarada fora do callback não
     * é visível dentro dele ("Hook scoping error"), lição já registrada no
     * `tarefas_auditoria.js`.
     */
    const recalcular = function (app, rotulo) {
      let atualizadas = 0
      let lidas = 0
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
          '[tarefas-atraso] ' +
            rotulo +
            ': lidas=' +
            lidas +
            ' atualizadas=' +
            atualizadas +
            (erro ? ' ERRO=' + erro : ''),
        )
      } catch (_) {}
      return atualizadas
    }

    /**
     * Correção imediata: as vencidas de hoje passam a mostrar o atraso real
     * sem esperar a madrugada.
     */
    try {
      recalcular(app, 'no apply')
    } catch (_) {}

    /**
     * Cron diário. A chave entra na Gestão Alertas (a tela lê `alertas_crons`),
     * então ela nasce configurada e visível para o dono poder desligar.
     */
    cronAdd('tarefas_recalcular_atraso', '10 8 * * *', () => {
      /** PORTAO DA TELA (Gestão Alertas): registro diário, quem manda é a configuração */
      const _cronBate = function (expr, d) {
        const p = String(expr || '')
          .trim()
          .split(/\s+/)
        if (p.length < 5) return false
        const bate = function (campo, valor, minV, maxV) {
          if (campo === '*' || campo === '?') return true
          const partes = String(campo).split(',')
          for (let i = 0; i < partes.length; i++) {
            let faixa = partes[i]
            let passo = 1
            const barra = faixa.indexOf('/')
            if (barra >= 0) {
              passo = parseInt(faixa.slice(barra + 1), 10)
              if (isNaN(passo) || passo < 1) passo = 1
              faixa = faixa.slice(0, barra)
            }
            let ini = 0
            let fim = 0
            if (faixa === '*' || faixa === '') {
              ini = minV
              fim = maxV
            } else if (faixa.indexOf('-') > 0) {
              const ab = faixa.split('-')
              ini = parseInt(ab[0], 10)
              fim = parseInt(ab[1], 10)
            } else {
              ini = parseInt(faixa, 10)
              fim = barra >= 0 ? maxV : ini
            }
            if (isNaN(ini) || isNaN(fim)) continue
            if (valor < ini || valor > fim) continue
            if (passo <= 1) return true
            if ((valor - ini) % passo === 0) return true
          }
          return false
        }
        /**
         * DIA DO MES E DIA DA SEMANA: OU, como o cron do Unix.
         * MEDIDO em 23/12/2026: entre os 9 hooks que carregam este matcher
         * existiam 3 versões, e duas exigiam os DOIS restritos ao mesmo tempo
         * (`0 22 1 * 5` disparava 1×/ano em vez de 63). Alinhado ao padrão.
         */
        const domRestrito = p[2] !== '*'
        const dowRestrito = p[4] !== '*'
        if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
        if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
        if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
        if (domRestrito && dowRestrito) {
          return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
        }
        if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
        return bate(p[2], d.getUTCDate(), 1, 31)
      }
      const _deveRodar = function (chave, padrao) {
        let cfg = null
        try {
          cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
        } catch (e) {
          return _cronBate(padrao, new Date())
        }
        if (!cfg) return _cronBate(padrao, new Date())
        if (cfg.get('ativo') === false) return false
        const ov = String(cfg.getString('cron_ativo') || '').trim()
        const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
        return _cronBate(usa, new Date())
      }
      if (!_deveRodar('tarefas_recalcular_atraso', '10 8 * * *')) return

      let atualizadas = 0
      try {
        const tarefas = $app.findRecordsByFilter(
          'tarefas',
          "status != 'concluida' && prazo != ''",
          'prazo',
          2000,
          0,
        )
        const agora = new Date()
        const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
        for (const rec of tarefas || []) {
          const prazo = String(rec.getString('prazo') || '').slice(0, 10)
          if (!prazo) continue
          const p = prazo.split('-')
          if (p.length !== 3) continue
          const diaP = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
          if (isNaN(diaP.getTime())) continue
          const dias = Math.round((hoje.getTime() - diaP.getTime()) / 86400000)
          const novo = dias > 0 ? dias : 0
          if (rec.getInt('dias_atraso') === novo) continue
          rec.set('dias_atraso', novo)
          $app.save(rec)
          atualizadas++
        }
      } catch (err) {
        try {
          console.log('[tarefas-atraso] cron falhou: ' + String(err).slice(0, 160))
        } catch (_) {}
      }
      try {
        console.log('[tarefas-atraso] cron: atualizadas=' + atualizadas)
      } catch (_) {}
    })

    /* Registro na Gestão Alertas, para o dono ver e poder desligar */
    try {
      const col = app.findCollectionByNameOrId('alertas_crons')
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('alertas_crons', "chave = 'tarefas_recalcular_atraso'")
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', 'tarefas_recalcular_atraso')
        rec.set('descricao', 'Recalcula dias_atraso das tarefas em aberto (05:10 BRT)')
        rec.set('categoria', 'Tarefas')
        rec.set('hook', 'tarefas_auditoria')
        rec.set('cron_ativo', '10 8 * * *')
        rec.set('intervalo_humano', 'Diário às 05:10')
        rec.set('ativo', true)
        rec.set('critico', false)
        rec.set('falhas_seguidas', 0)
        app.save(rec)
      }
    } catch (err) {
      try {
        console.log(
          '[tarefas-atraso] registro no alertas_crons falhou: ' + String(err).slice(0, 140),
        )
      } catch (_) {}
    }
  },
  (app) => {
    /* rollback: nada a desfazer no dado — o campo continua existindo */
  },
)
