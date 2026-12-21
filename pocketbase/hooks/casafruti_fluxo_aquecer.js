/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CRON: AQUECE O CACHE DO FLUXO DE CAIXA (dia e card)
// ============================================================================
// PEDIDO DO DONO — 21/12/2026 (pendência "a").
//
// PROBLEMA QUE ELE RESOLVE (medido 21/12)
// --------------------------------------
//   O Fluxo diário NÃO tinha carga agendada. Se ninguém abre o card, o cache
//   vence (TTL 720 min) e a próxima abertura paga o custo cheio:
//     · uma loja ............. 6,8–8,4 s
//     · consolidado (1 chamada) ~10 s
//   Quem abre de manhã espera; com o cache quente, 0,0 s.
//
// O QUE ELE FAZ
// -------------
// Chama as PRÓPRIAS rotas por HTTP interno, SEM `forcar=1`. A rota continua
// sendo a única fonte da lógica — este hook não recalcula nada, só "pede".
//
//   ?fluxo=card  × 3 campos de data (vencimento, negociação, baixa)
//   ?fluxo=dia   × 3 campos de data
//
// = 6 alvos do mês corrente, por rodada.
//
// AUTENTICAÇÃO — mesmo padrão de `casafruti_des_aquecer.js`, que funciona:
// `Authorization: <PB_SUPERUSER_TOKEN>`, com o segredo do cron como segunda
// tentativa. NÃO faz login (`auth-with-password` por HTTP já consumiu cota).
//
// ENDEREÇO — o host INTERNO. `meta.appURL` aponta para o domínio público, que
// devolve o HTML do SPA em `/backend/v1/*`.
// ============================================================================

cronAdd('casafruti_fluxo_aquecer', '40 * * * *', () => {
  const log = function (m) {
    try {
      console.log('[fluxo-aquecer] ' + m)
    } catch (_) {}
  }

  // ------------------------------------------------------------------
  // ENDEREÇO INTERNO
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
    log('sem endereço interno configurado — nada a fazer')
    return
  }

  // ------------------------------------------------------------------
  // AUTENTICAÇÃO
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
    log('sem PB_SUPERUSER_TOKEN nem segredo — não consigo autenticar')
    return
  }

  const chamar = function (url, rotulo) {
    const t0 = Date.now()
    try {
      const headers = { 'Content-Type': 'application/json' }
      if (superToken) headers.Authorization = superToken
      if (segredo) headers['x-pge-cron-secret'] = segredo
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: headers,
        /* 240 s: maior que o prazo do gateway, de propósito — se o cron
           desistisse antes, a rota seguiria calculando e o cache nunca
           esquentaria para o próximo usuário. */
        timeout: 240,
      })
      const ms = Date.now() - t0
      let doCache = false
      try {
        doCache = r.json && r.json.cache && r.json.cache.hit === true
      } catch (_) {}
      log(
        rotulo +
          ' -> HTTP ' +
          r.statusCode +
          ' em ' +
          Math.round(ms) +
          'ms' +
          (doCache ? ' (cache quente)' : ' (calculado agora)'),
      )
      return r.statusCode === 200
    } catch (e) {
      log(rotulo + ' EXCEÇÃO em ' + Math.round(Date.now() - t0) + 'ms: ' + String(e).slice(0, 120))
      return false
    }
  }

  // ------------------------------------------------------------------
  // ALVOS
  // ------------------------------------------------------------------
  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  /** os três campos de data que o card oferece */
  const campos = ['', '&campo=data', '&campo=baixa']
  const rotuloCampo = function (c) {
    return c === '&campo=data' ? 'negociacao' : c === '&campo=baixa' ? 'baixa' : 'vencimento'
  }

  let ok = 0
  let erro = 0
  const tInicio = Date.now()

  for (let i = 0; i < campos.length; i++) {
    /* ---- card: os totais do mês, M.A e A.A ---- */
    const urlCard =
      base + '/backend/v1/casafruti/grupos-arvore?fluxo=card&ano=' + ano + '&mes=' + mes + campos[i]
    if (chamar(urlCard, 'card ' + rotuloCampo(campos[i]))) ok++
    else erro++

    /* ---- dia: a grade do mês ---- */
    const urlDia =
      base + '/backend/v1/casafruti/grupos-arvore?fluxo=dia&ano=' + ano + '&mes=' + mes + campos[i]
    if (chamar(urlDia, 'dia ' + rotuloCampo(campos[i]))) ok++
    else erro++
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
