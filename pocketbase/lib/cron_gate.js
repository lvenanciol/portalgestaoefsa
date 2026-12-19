/// <reference path="../../pb_data/types.d.ts" />
/**
 * PORTÃO DOS CRONS — decide se o job roda AGORA (19/12/2026)
 * ===========================================================
 * O DONO autorizou ligar o override da tela "Gestão Alertas" nos crons.
 *
 * O PROBLEMA QUE ELE RESOLVE
 * `cronAdd('nome', 'expressao', cb)` registra o horário em CÓDIGO e o
 * PocketBase não tem API para trocar isso em runtime. Então, para a tela
 * poder mudar horário e pausar, o registro do código passa a ser FREQUENTE
 * (`*\/5 * * * *`) e quem decide "é agora?" é este portão, a cada tique.
 *
 * As três decisões que ele toma:
 *   1. PAUSADO  — `ativo = false` na coleção: não roda.
 *   2. HORÁRIO  — usa `cron_ativo` (tela) se houver, senão o padrão do código.
 *   3. SEM DADO — se o registro não existe ou a leitura falha, volta ao PADRÃO
 *                 do código. Perder a configuração não pode desligar alerta.
 *
 * POR QUE VIVE EM `lib/` E NÃO NO TOPO DO HOOK
 * O JSVM executa callbacks em outro pool de VMs: declaração no topo do
 * arquivo dá "Hook scoping error". Um módulo carregado com `require()` dentro
 * do callback funciona, e evita copiar o mesmo matcher em 18 lugares — cópia
 * em 18 lugares é onde uma correção deixa 17 para trás.
 */

/**
 * O matcher de cron.
 * Suporta `*`, `n`, `a-b`, `a,b,c`, `*\/n` e `a-b/n` — o suficiente para todo
 * cron que existe neste projeto. Compara SEMPRE em UTC, que é o fuso do
 * `cronAdd` do PocketBase (o app exibe em BRT, o cron pensa em UTC).
 */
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
      /* `5` é o valor 5; `5/10` é 5,15,25... até o máximo */
      fim = barra >= 0 ? maxV : ini
    }
    if (isNaN(ini) || isNaN(fim)) continue
    /**
     * COMPARA SEM LAÇO — o laço `for (v=ini; v<=fim; v+=passo)` estourava
     * quando o passo vinha 0 ou negativo e devolvia NaN. Aqui é aritmética
     * direta: está na faixa E (valor - início) é múltiplo do passo.
     */
    if (valor < ini || valor > fim) continue
    if (passo <= 1) return true
    if ((valor - ini) % passo === 0) return true
  }
  return false
}

/**
 * `cronBate('20 11 * * *', new Date())` → true se a data casa com a expressão.
 * Granularidade de MINUTO: o tique do PocketBase é de minuto.
 */
const cronBate = function (expr, d) {
  const p = String(expr || '')
    .trim()
    .split(/\s+/)
  if (p.length < 5) return false
  const min = d.getUTCMinutes()
  const hor = d.getUTCHours()
  const dom = d.getUTCDate()
  const mes = d.getUTCMonth() + 1
  const dow = d.getUTCDay() /* 0 = domingo, igual ao cron do PB */
  if (!bate(p[0], min, 0, 59)) return false
  if (!bate(p[1], hor, 0, 23)) return false
  if (!bate(p[2], dom, 1, 31)) return false
  if (!bate(p[3], mes, 1, 12)) return false
  /**
   * DIA DA SEMANA: a regra clássica do cron é OR entre `dom` e `dow` quando
   * os DOIS são restritos. Copiar só o `dow` faria `0 0 1 * *` (dia 1 de
   * qualquer mês) rodar também em todo dia 1º que não fosse o domingo certo.
   */
  const domRestrito = p[2] !== '*'
  const dowRestrito = p[4] !== '*'
  if (domRestrito && dowRestrito) {
    return bate(p[2], dom, 1, 31) || bate(p[4], dow, 0, 6)
  }
  if (!bate(p[4], dow, 0, 6)) return false
  return true
}

/**
 * A decisão. Devolve `{ roda, motivo, cron }`.
 * `motivo` existe para o diagnóstico: quando um alerta não sai, a primeira
 * pergunta é "ele foi pausado ou o horário não bateu?".
 */
const deveRodar = function (chave, cronPadrao, agora) {
  const d = agora || new Date()
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
  } catch (e) {
    /* coleção ausente ou erro de leitura: volta ao padrão do código */
    return { roda: cronBate(cronPadrao, d), motivo: 'sem_config', cron: cronPadrao }
  }

  if (!cfg) {
    return { roda: cronBate(cronPadrao, d), motivo: 'sem_registro', cron: cronPadrao }
  }

  /**
   * PAUSA. O campo nasce `false` no PocketBase quando não é setado, então
   * "não existe valor" e "desligado" ficam iguais. Para não transformar um
   * registro criado só com horário em "pausado" por acidente, trato como
   * ATIVO todo registro que nunca teve o campo tocado — e a rota de config
   * grava `ativo: true` explicitamente ao criar.
   */
  const temAtivo = cfg.get('ativo')
  if (temAtivo === false) {
    return { roda: false, motivo: 'pausado', cron: '' }
  }

  const override = String(cfg.getString('cron_ativo') || '').trim()
  const cron = override || cronPadrao
  /* override inválido não pode matar o job: cai no padrão */
  const usa = String(cron).trim().split(/\s+/).length >= 5 ? cron : cronPadrao
  return {
    roda: cronBate(usa, d),
    motivo: override ? 'tela' : 'codigo',
    cron: usa,
  }
}

/**
 * Carimba a execução no catálogo. Chamado DEPOIS que o portão autorizou —
 * é o que faz a coluna "última execução" da tela dizer a verdade.
 * Falha nunca derruba o job: o carimbo é registro, não regra.
 */
const marcarExecucao = function (chave, status, duracaoMs, erro) {
  try {
    const rec = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    if (!rec) return
    rec.set('ultima_execucao', new DateTime().string())
    rec.set('ultimo_status', String(status || 'rodou').slice(0, 40))
    rec.set('ultima_duracao_ms', Number(duracaoMs) || 0)
    rec.set('ultimo_erro', String(erro || '').slice(0, 1000))
    if (status === 'falhou') {
      rec.set('falhas_seguidas', (rec.getInt('falhas_seguidas') || 0) + 1)
    } else {
      rec.set('falhas_seguidas', 0)
    }
    $app.save(rec)
  } catch (_) {}
}

module.exports = {
  cronBate: cronBate,
  deveRodar: deveRodar,
  marcarExecucao: marcarExecucao,
}
