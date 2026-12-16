/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CRON: AQUECE O CACHE DO VAREJO (22/11/2026)
//
// PROBLEMA QUE ESTE HOOK RESOLVE
// ------------------------------
// Medido em 22/11/2026 nos logs de produção:
//   GET /varejo/canais?metrica=faturamento&forcar=1  ->  77.480 ms
//   GET /varejo/canais?metrica=cmv&forcar=1          ->  26.537 ms
//   GET /varejo/quebra?forcar=1                      ->   7.475 ms
//   GET /varejo/canais (sem forcar, cache vazio)      -> 228.032 ms (timeout)
//
// A tela abre em 0,04 s com o cache quente, mas o PRIMEIRO acesso a cada mês
// paga o cálculo inteiro — e nesse tempo o navegador desiste. Cada coluna
// nova que o dono pede aumenta esse custo. Foi o que impediu a validação de
// várias entregas entre 22 e 23/11.
//
// O QUE ELE FAZ
// -------------
// Chama as PRÓPRIAS rotas por HTTP interno, SEM `forcar=1` (mudado em
// 16/12/2026, ver o bloco A+B+C mais abaixo neste arquivo). A rota continua
// sendo a única fonte da lógica: este hook não recalcula nada, só "pede", e
// se ela já estiver quente em `sankhya_cache` a própria rota responde do
// cache em milissegundos.
//
// Por que não duplicar o SQL aqui: seria dois lugares mantendo a mesma regra
// de negócio — exatamente o que já me fez servir número divergente em 21/11
// (chave de cache travada em v21 enquanto o código já estava em v27).
//
// AUTENTICAÇÃO
// ------------
// NÃO faz login. Usa o segredo interno `PGE_PROXY_SECRET` no header
// `x-pge-cron-secret`, que as rotas aceitam como identidade de serviço.
// Motivo: `auth-with-password` por HTTP consumiu a cota do PocketBase hoje
// (400 "Failed to authenticate.") e derrubou todas as validações.
//
// JANELA AQUECIDA
// ---------------
// Mês corrente (e, na rodada das 03:15 UTC, também -1 e -2), nas três
// métricas de canais + a quebra. Desde 16/12/2026 (opção C): o mês corrente
// é aquecido de hora em hora, porque é o único que muda; os dois fechados
// entram uma vez por dia.
// ============================================================================

cronAdd('varejo_aquecer_cache', '15 * * * *', () => {
  const log = function (m) {
    try {
      console.log('[aquecer] ' + m)
    } catch (_) {}
  }

  // ------------------------------------------------------------------
  // ENDEREÇO E SEGREDO
  // ------------------------------------------------------------------
  // ==================================================================
  // 23/11/2026 — ENDEREÇO INTERNO, NÃO O DOMÍNIO PÚBLICO.
  //
  // MEDIDO nos logs: 12 chamadas por rodada com HTTP 401 (22:15). A causa
  // NÃO era autenticação: `meta.appURL` aponta para o domínio público, e
  // esse endereço responde **403 (Cloudflare, error 1010)** antes de chegar
  // ao PocketBase — o segredo nunca era lido.
  //
  // As rotas `/backend/v1/*` só existem no host interno. É o mesmo achado
  // já registrado para o PGE: no domínio público o `/api/*` devolve o HTML
  // da SPA; o interno é `...b4d94.shrd01.internal.goskip.dev`.
  //
  // Preferência: secret PGE_INTERNAL_URL; se não houver, deriva do appURL.
  // ==================================================================
  let projetoBase = ''
  try {
    const interno = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (interno && interno.indexOf('http') === 0) projetoBase = interno
  } catch (_) {}

  if (!projetoBase) {
    try {
      const s = $app.settings()
      const host = String((s.meta && s.meta.appURL) || '')
        .replace(/\/$/, '')
        .replace('://', '://')
      if (host && host.indexOf('http') === 0) {
        // troca o domínio público pelo host interno do mesmo projeto
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        projetoBase = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
  }

  if (!projetoBase) {
    log('sem endereço interno configurado — nada a fazer')
    return
  }
  log('base=' + projetoBase)

  // 23/11/2026 — segredo DEDICADO ao aquecimento. Antes usava
  // PGE_PROXY_SECRET, que também assina o proxy Sankhya: se o valor
  // divergisse entre os dois usos, o cron levava 401 em tudo.
  // ==================================================================
  // 23/11/2026 — AUTENTICAÇÃO QUE COMPROVADAMENTE FUNCIONA.
  //
  // MEDI repetidamente: o header `x-pge-cron-secret` NÃO chega às rotas
  // `/backend/v1/*` por `$http.send` interno (a rota responde 401 do próprio
  // PocketBase, antes do meu código — nem o `?diag=1` roda).
  //
  // O cron `varejo_aquecer_comercial` (mesmo projeto, rodando de 30 em 30
  // min) usa `Authorization: <PB_SUPERUSER_TOKEN>` e SEMPRE funcionou.
  // Adoto o mesmo padrão aqui; o segredo fica só como segunda tentativa.
  // ==================================================================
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
  log('auth=' + (superToken ? 'superuser' : 'segredo'))

  /*
   * A + B + C — APROVADO PELO DONO EM 16/12/2026
   * ============================================
   * O DONO, medindo comigo:
   *   "varejo_aquecer_cache rodar as oportunidades de melhoria identificadas"
   *   "A + B + C juntos"
   *
   * O DEFEITO MEDIDO
   * ----------------
   * A rota `/varejo/canais` JA TEM cache proprio, com TTL:
   *   - mes corrente:  6 horas
   *   - meses fechados: 24 horas
   * Mas este cron chamava SEMPRE com `&forcar=1`, que PULA essa verificacao.
   * Medido agora, mesma rota, mesmo instante:
   *   sem forcar (usa cache):  48 ms (dez)  ·  22 ms (nov)
   *   com forcar (o cron): 34.000 a 105.000 ms
   * Eram 12 chamadas por hora, cada uma de 34-105 s: 10 a 12 minutos de banco
   * saturado a cada hora, derrubando junto as telas do Casafruti.
   *
   * O QUE MUDA (as tres opcoes que o dono aprovou)
   * ----------------------------------------------
   * A) NAO forcar os meses FECHADOS. Mes fechado nao muda: recarregar de hora
   *    em hora e trabalho jogado fora. O cache de 24 h da rota basta.
   *
   * B) DEIXAR O TTL DA ROTA DECIDIR. Em vez de `forcar=1` cego, pergunto a
   *    rota sem forcar primeiro. Se ela responder do cache (`do_cache: true`),
   *    esta quente e nao faco nada. Se ela tiver de calcular, o proprio
   *    request aquece - que e exatamente o objetivo deste cron. Assim o cron
   *    fica IDEMPOTENTE: rodar de novo no mesmo minuto nao custa nada.
   *
   * C) MES CORRENTE de hora em hora; os DOIS FECHADOS uma vez por dia. O mes
   *    corrente e o unico que muda de verdade, e merece frescor de 1 h.
   *
   * RESULTADO ESPERADO
   * ------------------
   * De 12 chamadas de 34-105 s por hora para:
   *   - 1 a 4 chamadas do mes corrente por hora (so quando o cache venceu)
   *   - 4 chamadas dos fechados, UMA vez ao dia (na rodada das 03:15 UTC)
   * Sem perder frescor em nada que mude.
   *
   * O QUE NAO MUDA
   * --------------
   * - A rota continua sendo a unica fonte da logica. Este hook nao recalcula.
   * - As chaves de cache continuam as mesmas.
   * - A janela continua sendo corrente, -1 e -2.
   */
  const agora = new Date()
  const anoAtual = agora.getUTCFullYear()
  const mesAtual = agora.getUTCMonth() + 1
  const horaUTC = agora.getUTCHours()

  /* C) os fechados so entram na rodada das 03:15 UTC (00:15 BRT) */
  const HORA_DOS_FECHADOS = 3
  const rodadaDosFechados = horaUTC === HORA_DOS_FECHADOS

  const alvos = []
  for (let i = 0; i < 3; i++) {
    let m = mesAtual - i
    let a = anoAtual
    while (m < 1) {
      m += 12
      a -= 1
    }
    const ehCorrente = i === 0
    /* C) mes fechado entra so na rodada diaria */
    if (!ehCorrente && !rodadaDosFechados) continue
    alvos.push({ ano: a, mes: m, corrente: ehCorrente })
  }

  log(
    'alvos desta rodada: ' +
      alvos
        .map(function (x) {
          return x.ano + '/' + x.mes + (x.corrente ? '(corrente)' : '(fechado)')
        })
        .join(', ') +
      (rodadaDosFechados ? '' : ' — fechados ficam para a rodada das 03:15 UTC'),
  )

  /*
   * B) SEM forcar: pergunto a rota. Se ela vem do cache, esta quente e saiu.
   * Se ela tiver de calcular, este proprio request faz o aquecimento — e o
   * que este cron existe para fazer, sem forcar nada.
   *
   * `rotulo` entra no log; `ms` e devolvido para eu medir o efeito.
   */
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
        timeout: 240,
      })
      const ms = Date.now() - t0
      let doCache = false
      try {
        doCache = r.json && r.json.do_cache === true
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

  let ok = 0
  let erro = 0
  const tInicio = Date.now()

  for (let i = 0; i < alvos.length; i++) {
    const ano = alvos[i].ano
    const mes = alvos[i].mes
    /* A) sem `forcar=1` — o TTL da rota decide (opcao B) */
    const base = projetoBase + '/backend/v1/varejo/canais?ano=' + ano + '&mes=' + mes + '&metrica='

    const metricas = ['faturamento', 'cmv', 'quantidade']
    for (let k = 0; k < metricas.length; k++) {
      if (chamar(base + metricas[k], 'canais ' + ano + '/' + mes + ' ' + metricas[k])) ok++
      else erro++
    }

    const urlQ = projetoBase + '/backend/v1/varejo/quebra?ano=' + ano + '&mes=' + mes
    if (chamar(urlQ, 'quebra ' + ano + '/' + mes)) ok++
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
