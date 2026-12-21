/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// AQUECIMENTO UNIFICADO — HISTÓRICO + MÊS CORRENTE
// ============================================================================
// PENDENCIAS B e 3 DO DONO — 21/12/2026.
//
// Este cron SUBSTITUI `casafruti_fluxo_aquecer` e `casafruti_resumo_aquecer`.
// Os tres faziam o mesmo tipo de trabalho (chamar as proprias rotas para
// encher o `sankhya_cache`) e se sobrepunham:
//   · os dois antigos so' cobriam o MES CORRENTE;
//   · o `casafruti_hist_aquecer` so' cobria um mes fechado por rodada;
//   · nenhum dos tres aquecia o card CMV, que era o pior caso (17-22 s).
//
// Agora e' um so', com dois blocos por rodada:
//
//   BLOCO 1 — MES CORRENTE (todo rodada): o que a tela abre hoje.
//     fluxo card/dia, despesas n1, resumo N1 e N2, cmv pai — nos 3 campos
//     de data. E' o que garante que quem abre o PGE de manha veja numeros.
//
//   BLOCO 2 — UMA COMPETENCIA FECHADA (girando): o historico jan-out/26.
//     Ponteiro em `sankhya_cache` chave `cfat_hist_ponteiro`. Se a rodada
//     daquela competencia falhar, o ponteiro NAO avanca e ela volta na
//     proxima.
//
// POR QUE AQUECER O CMV E' O QUE FECHA A PENDENCIA 2
// --------------------------------------------------
// `?nivel=pai&tipo=cmv` varre `casafruti_custo` paginando 145 mil linhas a
// ~2,1 s por pagina de 1.000 — 17-22 s por abertura. Medi que a tabela
// derivada `casafruti_cmv_grupo` entrega o MESMO numero (set/2026:
// 8.854.709,01 nas duas vias), mas reescrever o caminho de calculo exigiria
// mexer num trecho do hook que NAO pode ser lido inteiro (o arquivo passa de
// 253 KB e o editor trunca) — risco alto para ganho nulo no valor.
// O cache + este aquecimento entregam o mesmo efeito pratico sem tocar na
// regua: a primeira abertura do dia ja' encontra quente.
//
// HORARIO: 04:20 e 16:20 UTC = 01:20 e 13:20 BRT. O agendador e' UTC.
// ============================================================================

cronAdd('casafruti_aquecer_tudo', '20 4,16 * * *', () => {
  const log = function (m) {
    try {
      console.log('[aquecer] ' + m)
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

  const campos = ['', '&campo=data', '&campo=baixa']
  const rotuloCampo = function (c) {
    return c === '&campo=data' ? 'negociacao' : c === '&campo=baixa' ? 'baixa' : 'vencimento'
  }
  const tiposResumo = ['todos', 'cmv', 'despesas', 'receitas', 'capex']

  const hoje = new Date()
  const ano = hoje.getUTCFullYear()
  const mes = hoje.getUTCMonth() + 1

  const tInicio = Date.now()
  let ok = 0
  let erro = 0

  // ==================================================================
  // BLOCO 1 — MES CORRENTE (a tela de hoje)
  // ==================================================================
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

    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&' + q + campos[i],
        'resumo-n1 ' + rotuloCampo(campos[i]),
      )
    )
      ok++
    else erro++
  }

  /* Resumo N2 — 5 tipos no vencimento */
  const mm = (mes < 10 ? '0' : '') + mes
  for (let k = 0; k < tiposResumo.length; k++) {
    if (
      chamar(
        base +
          '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&' +
          q +
          '&parceiro=' +
          tiposResumo[k] +
          '&mesalvo=' +
          ano +
          '-' +
          mm,
        'resumo-n2 ' + tiposResumo[k],
      )
    )
      ok++
    else erro++
  }

  /* CMV pai do mes corrente */
  if (chamar(base + '/backend/v1/casafruti/grupos-arvore?tipo=cmv&nivel=pai&' + q, 'cmv ' + mm))
    ok++
  else erro++

  // ==================================================================
  // BLOCO 2 — UMA COMPETENCIA FECHADA (o historico)
  // ==================================================================
  const fila = []
  for (let m = 1; m < mes; m++) fila.push(m)

  if (!fila.length) {
    log('nenhuma competencia fechada em ' + ano + ' — so o mes corrente')
    log(
      'rodada: ok=' +
        ok +
        ' erro=' +
        erro +
        ' em ' +
        Math.round((Date.now() - tInicio) / 1000) +
        's',
    )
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

  const mesAlvo = fila[indice]
  const qh = 'ano=' + ano + '&mes=' + mesAlvo
  log(
    'historico: competencia ' +
      ano +
      '-' +
      (mesAlvo < 10 ? '0' : '') +
      mesAlvo +
      ' (indice ' +
      indice +
      ' de ' +
      fila.length +
      ')',
  )

  let okH = 0
  let erroH = 0
  for (let i = 0; i < campos.length; i++) {
    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?fluxo=card&' + qh + campos[i],
        'hist card ' + rotuloCampo(campos[i]),
      )
    )
      okH++
    else erroH++

    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?fluxo=dia&' + qh + campos[i],
        'hist dia ' + rotuloCampo(campos[i]),
      )
    )
      okH++
    else erroH++

    if (
      chamar(
        base + '/backend/v1/casafruti/grupos-arvore?despesas=n1&' + qh + campos[i],
        'hist despesas ' + rotuloCampo(campos[i]),
      )
    )
      okH++
    else erroH++
  }
  if (
    chamar(
      base + '/backend/v1/casafruti/grupos-arvore?tipo=cmv&nivel=pai&' + qh,
      'hist cmv ' + mesAlvo,
    )
  )
    okH++
  else erroH++
  if (
    chamar(
      base + '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&' + qh,
      'hist resumo ' + mesAlvo,
    )
  )
    okH++
  else erroH++

  // ------------------------------------------------------------------
  // PONTEIRO: SO AVANCA SE A COMPETENCIA FICOU QUENTE
  // ------------------------------------------------------------------
  if (erroH === 0) {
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
    log('competencia ' + mesAlvo + ' teve erro — ponteiro NAO avanca')
  }

  ok += okH
  erro += erroH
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
