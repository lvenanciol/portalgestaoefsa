/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// AQUECIMENTO DO HISTORICO — JANEIRO A OUTUBRO DE 2026
// ============================================================================
// PENDENCIA B DO DONO — 21/12/2026:
//   "Carregamento dos cards/indicadores de jan/26 a out/26 estao muito lentos.
//    Verifique se estao atualizados e o aquecimento para melhor performance."
//
// DIAGNOSTICO MEDIDO (21/12)
// --------------------------
//   Fluxo card, a frio, uma competencia por vez:
//     2026-01 ...    32 ms  (cache quente)
//     2026-02 ... 22.520 ms
//     2026-03 ... 35.437 ms
//     2026-04 ... 57.387 ms
//     2026-05 ... 47.376 ms
//     2026-06 ... 28.702 ms
//     2026-07 ... 55.931 ms
//     2026-08 ... 59.283 ms
//     2026-09 ... 75.487 ms
//     2026-10 ... HTTP 504 (estourou os 120 s do gateway)
//   Segunda chamada da MESMA competencia: 25-32 ms.
//
//   Ou seja: o cache funciona e grava. O que faltava era (1) alguem pagar
//   esse custo fora do horario de uso e (2) o cache nao vencer em 12 h num
//   dado que nao muda mais. O item (2) foi resolvido no hook com TTL de 30
//   dias para mes fechado; este cron resolve o (1).
//
// O QUE ESTE CRON FAZ
// -------------------
// Uma competencia por rodada, duas vezes por dia (01:20 e 13:20 BRT = 04:20 e
// 16:20 UTC, porque o agendador do PocketBase roda em UTC), girando
// o ponteiro em `sankhya_cache` (chave `cfat_hist_ponteiro`). Assim:
//   · nao existe rajada de 10 meses de ERP em cima do horario comercial;
//   · o mes ja aquecido continua valido por 30 dias, entao a roda completa
//     uma vez e depois so confirma;
//   · se uma rodada falhar, o ponteiro NAO avanca — ele volta naquela
//     competencia na proxima.
//
// ALVOS POR RODADA (o que a tela abre para o mes)
//   fluxo=card   x 3 campos de data
//   fluxo=dia    x 3 campos de data
//   despesas=n1  x 3 campos de data
//   tipo=cmv&nivel=pai
//   fluxo=resumo (N1)
// = 11 chamadas por rodada.
// ============================================================================

/* 04:20 e 16:20 UTC = 01:20 e 13:20 BRT. O agendador e' UTC — nao confundir. */
cronAdd('casafruti_hist_aquecer', '20 4,16 * * *', () => {
  const log = function (m) {
    try {
      console.log('[hist-aquecer] ' + m)
    } catch (_) {}
  }

  // ------------------------------------------------------------------
  // ENDERECO INTERNO
  // ------------------------------------------------------------------
  let base = ''
  try {
    const interno = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (interno && interno.indexOf('http') === 0) base = interno
  } catch (_) {}

  if (!base) {
    try {
      const s = $app.settings()
      const host = String((s.meta && s.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9-]+)\.goskip\.app$/i)
        base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
  }

  if (!base) {
    log('sem endereco interno — nada a fazer')
    return
  }

  // ------------------------------------------------------------------
  // AUTENTICACAO
  // ------------------------------------------------------------------
  let superToken = ''
  try {
    superToken = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  } catch (_) {}

  let segredo = ''
  try {
    segredo = String($secrets.get('PGE_CRON_SECRET') || '').trim()
  } catch (_) {}
  if (!segredo) {
    try {
      segredo = String($secrets.get('PGE_PROXY_SECRET') || '').trim()
    } catch (_) {}
  }

  if (!superToken && !segredo) {
    log('sem PB_SUPERUSER_TOKEN nem segredo — nao consigo autenticar')
    return
  }

  const chamar = function (url, rotulo, prazo) {
    const t0 = Date.now()
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (superToken) headers.Authorization = superToken
      if (segredo) headers['x-pge-cron-secret'] = segredo
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: headers,
        /* maior que o prazo do gateway de proposito: se o cron desistisse
           antes, a rota continuaria calculando e o cache nao esquentaria */
        timeout: prazo || 240,
      })
      const ms = Date.now() - t0
      let quente = false
      try {
        quente = r.json && r.json.cache && r.json.cache.hit === true
      } catch (_) {}
      log(
        rotulo +
          ' -> HTTP ' +
          r.statusCode +
          ' em ' +
          Math.round(ms / 1000) +
          's' +
          (quente ? ' (ja quente)' : ' (calculado)'),
      )
      return r.statusCode === 200
    } catch (e) {
      log(
        rotulo +
          ' EXCECAO em ' +
          Math.round((Date.now() - t0) / 1000) +
          's: ' +
          String(e).slice(0, 120),
      )
      return false
    }
  }

  // ------------------------------------------------------------------
  // QUAL COMPETENCIA ESTA VEZ
  // ------------------------------------------------------------------
  /**
   * Fila: os meses FECHADOS de 2026, de janeiro ate o mes anterior ao atual.
   * Em dezembro/2026 isso e janeiro..novembro (11 competencias).
   */
  const hoje = new Date()
  const anoHoje = hoje.getUTCFullYear()
  const mesHoje = hoje.getUTCMonth() + 1

  const fila = []
  for (let m = 1; m < mesHoje; m++) fila.push({ ano: anoHoje, mes: m })

  if (!fila.length) {
    log('nenhuma competencia fechada em ' + anoHoje + ' ainda — nada a fazer')
    return
  }

  const CHAVE_PONTEIRO = 'cfat_hist_ponteiro'
  let indice = 0
  try {
    const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_PONTEIRO })
    if (rec) {
      const v = parseInt(String(rec.getString('payload') || '0'), 10)
      if (!isNaN(v) && v >= 0) indice = v % fila.length
    }
  } catch (_) {}

  const alvo = fila[indice]
  const ano = alvo.ano
  const mes = alvo.mes
  log(
    'competencia ' +
      ano +
      '-' +
      (mes < 10 ? '0' : '') +
      mes +
      ' (indice ' +
      indice +
      ' de ' +
      fila.length +
      ')',
  )

  // ------------------------------------------------------------------
  // AS CHAMADAS
  // ------------------------------------------------------------------
  const campos = ['', '&campo=data', '&campo=baixa']
  const rotuloCampo = function (c) {
    return c === '&campo=data' ? 'negociacao' : c === '&campo=baixa' ? 'baixa' : 'vencimento'
  }

  let ok = 0
  let erro = 0
  const tInicio = Date.now()
  const q = 'ano=' + ano + '&mes=' + mes

  for (let i = 0; i < campos.length; i++) {
    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?fluxo=card&' + q + campos[i],
        'card ' + rotuloCampo(campos[i]),
      )
    )
      ok++
    else erro++

    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?fluxo=dia&' + q + campos[i],
        'dia ' + rotuloCampo(campos[i]),
      )
    )
      ok++
    else erro++

    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?despesas=n1&' + q + campos[i],
        'despesas ' + rotuloCampo(campos[i]),
      )
    )
      ok++
    else erro++
  }

  /* CMV por grupo (arvore pai) — a visao padrao do card */
  if (chamar(base + '/backend/v1/casafruti/grupos-arvore?tipo=cmv&nivel=pai&' + q, 'cmv pai')) ok++
  else erro++

  /* Resumo do Fluxo (N1: mes x tipo) */
  if (chamar(base + '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&' + q, 'resumo n1')) ok++
  else erro++

  // ------------------------------------------------------------------
  // PONTEIRO: SO AVANCA SE A COMPETENCIA FICOU QUENTE
  // ------------------------------------------------------------------
  if (erro === 0) {
    try {
      let recP = null
      try {
        recP = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_PONTEIRO })
      } catch (_) {}
      if (recP) {
        recP.set('payload', String((indice + 1) % fila.length))
        recP.set('gerado_em', new Date().toISOString())
        $app.save(recP)
      } else {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        const novo = new Record(col)
        novo.set('chave', CHAVE_PONTEIRO)
        novo.set('payload', String((indice + 1) % fila.length))
        novo.set('gerado_em', new Date().toISOString())
        $app.save(novo)
      }
    } catch (e) {
      log('ponteiro NAO gravado: ' + String(e).slice(0, 120))
    }
  } else {
    log(
      'competencia ' + ano + '-' + mes + ' teve erro — ponteiro NAO avanca, volta nela na proxima',
    )
  }

  log(
    'rodada concluida: ok=' +
      ok +
      ' erro=' +
      erro +
      ' em ' +
      Math.round((Date.now() - tInicio) / 1000) +
      's',
  )
})
