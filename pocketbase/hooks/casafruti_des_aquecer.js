/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CRON: AQUECE O CACHE DO DESEMPENHO E DO INVENTÁRIO
// ============================================================================
// PROBLEMA QUE ESTE HOOK RESOLVE — medido em 20/12/2026, 22:10 BRT
// ----------------------------------------------------------------
//   GET /casafruti/desempenho?ano=2026&mes=12  ->  HTTP 504 em 120,0 s (cache frio)
//   GET /casafruti/desempenho?ano=2026&mes=12  ->  HTTP 200 em   0,0 s (cache quente)
//   GET /casafruti/inventario?ano=2026&mes=12  ->  HTTP 200 em  42,2 s (cache frio)
//   GET /casafruti/inventario?ano=2026&mes=12  ->  HTTP 200 em   1,1 s (cache quente)
//
// O gateway corta em 120 s. Quando o cache da competência está vencido
// (TTL de 720 min no Desempenho), a PRIMEIRA abertura do dia estoura e o
// card pinta o erro como texto na tela: "Desempenho Casafruti: Something
// went wrong." Não é defeito de cálculo — é cache frio.
//
// O QUE ELE FAZ
// -------------
// Chama as PRÓPRIAS rotas por HTTP interno, SEM `forcar=1`. A rota continua
// sendo a única fonte da lógica: este hook não recalcula nada, só "pede".
// Se a competência já estiver quente, a rota responde do cache em ms e a
// rodada termina rápido.
//
// Por que não duplicar o SQL aqui: seria dois lugares mantendo a mesma regra
// de negócio — foi exatamente o que serviu número divergente em 21/11 neste
// projeto (chave travada em v21 com o código já em v27).
//
// AUTENTICAÇÃO
// ------------
// Mesmo padrão de `varejo_aquecer_cache`, que funciona desde 23/11:
// `Authorization: <PB_SUPERUSER_TOKEN>`, com o segredo só como segunda
// tentativa. NÃO faz login: `auth-with-password` por HTTP já consumiu a cota
// do PocketBase neste projeto e derrubou as validações.
//
// QUAL ENDEREÇO
// -------------
// O host INTERNO. `meta.appURL` aponta para o domínio público, que responde
// 403 (Cloudflare 1010) antes de chegar ao PocketBase — o segredo nunca
// seria lido. No público, `/backend/v1/*` devolve o HTML do SPA.
//
// JANELA AQUECIDA
// ---------------
// Mês corrente de hora em hora (`5 * * * *`), porque é o único que muda.
// Os dois meses fechados entram uma vez por dia, na rodada das 04:05 BRT
// (07:05 UTC) — fora do horário comercial.
// ============================================================================

/*
 * NOME — 21/12/2026. NAO reutilizar `casafruti_desempenho_aquecer`: esse nome
 * JA EXISTE em `casafruti_desempenho_cron.js` (cronAdd com `*\/5 * * * *` e um
 * portao em `alertas_crons` cujo padrao e `0 1 * * *`, ou seja 22:00 BRT).
 * Medido em 21/12 as 07:35 UTC: o PocketBase registrou o MEU nome com
 * `durationMs: 0` — colisao de nome faz o segundo cronAdd ser ignorado.
 * Nome novo, sem colisao, e o horario e' meu.
 */
cronAdd('casafruti_tela_aquecer', '*/5 * * * *', () => {
  const log = function (m) {
    try {
      console.log('[tela-aquecer] ' + m)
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
        // troca o domínio público pelo host interno do mesmo projeto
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
    log('sem PB_SUPERUSER_TOKEN nem segredo — nao consigo autenticar')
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
         * 240 s: a rota do Desempenho leva ate 120 s e o Inventario 42 s.
         * O timeout daqui e' maior que o do gateway de proposito — se ele
         * fosse menor, o cron desistiria enquanto a rota ainda calculava e
         * o cache nunca esquentaria.
         */
        timeout: 240,
      })
      const ms = Date.now() - t0
      /**
       * LEITURA DO CACHE — CORRIGIDA 23/12/2026.
       * =========================================
       * As rotas respondem `cache: 'hit'` (STRING — ver casafruti_inventario.js
       * linhas 195/644/695 e o N1 em 317). O teste anterior era
       * `r.json.cache.hit === true`: numa string, `.hit` é sempre `undefined`,
       * então a condição nunca era verdadeira e TODO acerto de cache era
       * impresso como "(calculado agora)".
       *
       * MEDIDO (23/12): 5 chamadas seguidas da rota responderam em 1.096–1.646 ms
       * com `cache: 'hit'` e `gerado_em` inalterado — cache quente — enquanto o
       * log dizia "calculado agora". O log era o errado, não o cache.
       *
       * Aceita as duas formas ('hit' e {hit:true}) porque o projeto usa string
       * hoje e pode mudar.
       */
      let doCache = false
      try {
        const c = r.json && r.json.cache
        if (c === 'hit') doCache = true
        else if (c && typeof c === 'object' && c.hit === true) doCache = true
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
      log(rotulo + ' EXCECAO em ' + Math.round(Date.now() - t0) + 'ms: ' + String(e).slice(0, 100))
      return false
    }
  }

  // ------------------------------------------------------------------
  // ALVOS
  // ------------------------------------------------------------------
  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1

  const alvos = [{ ano: ano, mes: mes }]

  /*
   * Os dois meses fechados entram uma vez por dia. Rodo entre 07:00 e 07:59
   * UTC (04:00-04:59 BRT), fora do horário comercial: o cálculo pesado não
   * disputa banco com quem está usando a tela.
   */
  const horaUtc = agora.getUTCHours()
  if (horaUtc === 7) {
    for (let k = 1; k <= 2; k++) {
      let a = ano
      let m = mes - k
      if (m <= 0) {
        m = m + 12
        a = a - 1
      }
      alvos.push({ ano: a, mes: m, fechado: true })
    }
  }

  log(
    'alvos: ' +
      alvos
        .map(function (x) {
          return x.ano + '/' + x.mes + (x.fechado ? '(fechado)' : '(corrente)')
        })
        .join(', '),
  )

  let ok = 0
  let erro = 0
  const tInicio = Date.now()

  for (let i = 0; i < alvos.length; i++) {
    const a = alvos[i].ano
    const m = alvos[i].mes

    /*
     * SEM `forcar=1`: pergunto a rota. Se ela vem do cache, está quente e
     * saiu em ms. Se tiver de calcular, este próprio request faz o
     * aquecimento — é para isso que o cron existe.
     */
    const urlDes = base + '/backend/v1/casafruti/desempenho?ano=' + a + '&mes=' + m
    if (chamar(urlDes, 'desempenho ' + a + '/' + m)) ok++
    else erro++

    const urlInv = base + '/backend/v1/casafruti/inventario?ano=' + a + '&mes=' + m
    if (chamar(urlInv, 'inventario ' + a + '/' + m)) ok++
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
