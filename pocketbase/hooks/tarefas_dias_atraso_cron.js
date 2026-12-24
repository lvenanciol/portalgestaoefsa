/// <reference path="../pb_data/types.d.ts" />

/**
 * CRON DE `dias_atraso` — 23/12/2026
 * ==================================
 * Mantém `tarefas.dias_atraso` atualizado sem depender de alguém editar a
 * tarefa.
 *
 * POR QUE ESTE ARQUIVO EXISTE (e não está na migration 0429)
 * ----------------------------------------------------------
 * Tentei criar este cron dentro da migration e o apply falhou com
 * `ReferenceError: cronAdd is not defined` — **migration não tem `cronAdd`,
 * só hook tem**. A migration 0429 ficou só com a correção do dado; o
 * agendamento vive aqui.
 *
 * O DEFEITO QUE ELE RESOLVE
 * -------------------------
 * `dias_atraso` era escrito apenas em `onRecordUpdateRequest`
 * (`tarefas_auditoria.js`, L23-40). Tarefa que ninguém edita mantém o valor
 * do dia em que foi criada para sempre. Medido em 23/12/2026: tarefa com
 * prazo 22/12 e status `pendente` mostrava atraso **0**.
 *
 * Como o alerta de atraso filtra `dias_atraso > 0`, o campo congelado em 0
 * **desliga o alerta** — a tarefa vence e ninguém é avisado.
 *
 * O QUE ELE FAZ
 * -------------
 * Diariamente às 05:10 BRT (`10 8 * * *` em UTC):
 *   1. percorre as tarefas com `status != 'concluida'` e `prazo` preenchido;
 *   2. grava `dias_atraso = max(0, hoje − prazo)` em dias de calendário;
 *   3. só grava o que mudou — não reescreve 132 registros toda noite nem
 *      dispara os hooks de auditoria à toa;
 *   4. loga quantas atualizou, para haver prova no log do Skip.
 *
 * As CONCLUÍDAS ficam intocadas: ali o campo carrega o atraso histórico
 * (prazo × concluida_em), que é informação, não estado corrente.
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
     * MEDIDO em 23/12/2026: entre os 9 hooks que carregam este matcher havia
     * 3 versões, e duas exigiam os DOIS restritos ao mesmo tempo — `0 22 1 * 5`
     * disparava 1×/ano em vez de 63. Aqui já nasce alinhado ao padrão.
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
  let lidas = 0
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
      lidas++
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
    console.log('[tarefas-atraso] cron: lidas=' + lidas + ' atualizadas=' + atualizadas)
  } catch (_) {}
})
