/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CRON: AQUECE O CACHE DO RESUMO DO FLUXO DE CAIXA
// ============================================================================
// PEDIDO DO DONO — 21/12/2026: "pré-aquecer o Resumo por cron".
//
// PROBLEMA QUE ELE RESOLVE (medido 21/12, relógio na mão)
// ------------------------------------------------------
//   N1 resumo (?fluxo=resumo) ................ 6,8–8,4 s  em toda abertura
//   N2 (?parceiro=cmv&mesalvo=...) ........... 4,6–17,3 s
//   A rota do N1 GRAVAVA o cache e nunca LIA — o `cache.hit` vinha sempre
//   falso. Corrigido no mesmo dia (chave `casafruti_fluxo_r2_*`). A partir
//   daí este cron tem o que servir: a tela abre em ms.
//
// O QUE ELE FAZ
// -------------
// Chama as PRÓPRIAS rotas por HTTP interno, SEM `forcar=1`. A rota continua
// sendo a única fonte da lógica — este hook não recalcula nada, só "pede".
//
//   N1: 3 aberturas, uma por campo de data (vencimento, negociação, baixa).
//   N2: os 2 tipos que abrem a tela (CMV e Despesas) × 3 campos de data.
//
// Por que só CMV e Despesas no N2: são as células que o dono abre para
// conferir as duas maiores massas. Receitas/Capex/Todos ficam para o clique
// (e ficam em cache na primeira abertura). Aquecer os 5 × 3 × 12 meses seria
// 180 consultas de 5–17 s por dia — custo de ERP sem retorno proporcional.
//
// AUTENTICAÇÃO — mesmo padrão de `casafruti_des_aquecer.js`, que funciona:
// `Authorization: <PB_SUPERUSER_TOKEN>`, com o segredo do cron como segunda
// tentativa. NÃO faz login (`auth-with-password` por HTTP já consumiu cota).
//
// ENDEREÇO — o host INTERNO. `meta.appURL` aponta para o domínio público, que
// devolve o HTML do SPA em `/backend/v1/*`.
// ============================================================================

cronAdd('casafruti_resumo_aquecer', '20 * * * *', () => {
  const log = function (m) {
    try {
      console.log('[resumo-aquecer] ' + m)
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
        /*
         * 240 s — maior que o prazo do gateway de propósito: se o cron
         * desistisse antes, a rota continuaria calculando e o cache nunca
         * esquentaria para o próximo usuário.
         */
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

  // ---- N1: mes x tipo, um por campo de data ----
  for (let i = 0; i < campos.length; i++) {
    const url =
      base +
      '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=' +
      ano +
      '&mes=' +
      mes +
      campos[i]
    if (chamar(url, 'N1 ' + rotuloCampo(campos[i]))) ok++
    else erro++
  }

  // ---- N2: CMV e Despesas, um por campo de data ----
  /**
   * 5 TIPOS x 3 CAMPOS — ampliado em 21/12/2026, a pedido do dono
   * ("Confirmo").
   *
   * Antes so' CMV e Despesas no vencimento. MEDIDO a frio em 21/12:
   *   despesas+negociacao = 61,6 s | receitas+negociacao = 48,1 s
   *   capex+negociacao = 44,5 s | cmv+baixa = 21,8 s
   * O navegador desiste antes e a tela pinta "fetch error" na primeira
   * abertura do N2. Com o cache quente, 0,0 s.
   *
   * Sao 15 alvos, ~4 min de ERP por rodada, de hora em hora fora do pico.
   */
  const tipos = ['todos', 'cmv', 'despesas', 'receitas', 'capex']
  for (let j = 0; j < campos.length; j++) {
    for (let k = 0; k < tipos.length; k++) {
      const url =
        base +
        '/backend/v1/casafruti/grupos-arvore?fluxo=resumo&ano=' +
        ano +
        '&mes=' +
        mes +
        '&parceiro=' +
        tipos[k] +
        '&mesalvo=' +
        ano +
        '-' +
        (mes < 10 ? '0' : '') +
        mes +
        campos[j]
      if (chamar(url, 'N2 ' + tipos[k] + ' ' + rotuloCampo(campos[j]))) ok++
      else erro++
    }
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
