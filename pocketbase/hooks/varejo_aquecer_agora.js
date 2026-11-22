/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// DISPARO MANUAL DO AQUECIMENTO (23/11/2026)
//
// Rota POST /backend/v1/varejo/aquecer-agora?ano=2026&mes=10
//
// POR QUE EXISTE
// --------------
// O cron `varejo_aquecer_cache` roda a cada hora (:15). Para provar uma
// correção de autenticação era preciso esperar a hora cheia — e eu já
// declarei "corrigido" duas vezes neste cron confiando em código lido, não
// em log. Esta rota permite disparar NA HORA e ver o resultado na hora.
//
// Ela chama as MESMAS rotas que o cron chama, pela mesma URL interna, com
// o mesmo segredo. Se aqui der 200, o cron também dará.
//
// AUTENTICAÇÃO: sessão de usuário OU o segredo do cron.
// ============================================================================

routerAdd('POST', '/backend/v1/varejo/aquecer-agora', (e) => {
  // ==================================================================
  // 23/11/2026 — A API CORRETA PARA LER HEADER É `e.request.header.get`.
  //
  // MEDIDO nesta rota com `?diag=1`: `e.requestInfo().headers` vinha SEMPRE
  // VAZIO (hdr_len=0) para qualquer header enviado — inclusive Authorization.
  // O guia do Skip (linha 472) diz: header é
  // `e.request.header.get("Name")` ou `requestInfo().headers[...]`, e foi
  // só o primeiro que funcionou aqui.
  //
  // Era essa a causa real do 401 do cron: o segredo chegava, mas a leitura
  // por `requestInfo().headers` devolvia vazio.
  // ==================================================================
  const hdr = (function () {
    try {
      const v = e.request.header.get('x-pge-cron-secret')
      if (v) return String(v).trim()
    } catch (_) {}
    try {
      const hs = e.requestInfo().headers || {}
      for (const k in hs) {
        if (String(k).toLowerCase() === 'x-pge-cron-secret') {
          return String(hs[k] || '').trim()
        }
      }
    } catch (_) {}
    return ''
  })()

  const sCron = (function () {
    try {
      return String($secrets.get('PGE_CRON_SECRET') || '').trim()
    } catch (_) {
      return ''
    }
  })()
  const sProxy = (function () {
    try {
      return String($secrets.get('PGE_PROXY_SECRET') || '').trim()
    } catch (_) {
      return ''
    }
  })()

  if (String((e.requestInfo().query || {}).diag || '') === '1') {
    return e.json(200, {
      hdr_len: hdr.length,
      hdr_prefixo: hdr.slice(0, 3),
      cron_len: sCron.length,
      proxy_len: sProxy.length,
      bate_cron: !!sCron && hdr === sCron,
      bate_proxy: !!sProxy && hdr === sProxy,
      tem_auth: !!e.auth,
    })
  }
  const viaCron = !!hdr && ((!!sCron && hdr === sCron) || (!!sProxy && hdr === sProxy))
  if (!e.auth && !viaCron) return e.unauthorizedError('Autenticação obrigatória.')

  const q = e.requestInfo().query || {}
  const agora = new Date()
  const ano = Number(q.ano || agora.getUTCFullYear())
  const mes = Number(q.mes || agora.getUTCMonth() + 1)
  // quais rotas disparar: canais (3 métricas) e/ou quebra
  const alvo = String(q.alvo || 'comercial') // comercial | quebra | tudo

  // endereço interno do backend (o domínio público não faz proxy)
  let base = ''
  try {
    const interno = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (interno && interno.indexOf('http') === 0) base = interno
  } catch (_) {}
  if (!base) {
    try {
      base = 'https://portal-de-gestao-executivo-b4d94.shrd01.internal.goskip.dev'
    } catch (_) {}
  }

  const segredo = sCron || sProxy
  let superToken = ''
  try {
    superToken = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  } catch (_) {}
  if (!segredo && !superToken) {
    return e.json(502, { ok: false, erro: 'Sem credencial para aquecer.' })
  }

  const chamar = function (url, rotulo) {
    const t0 = Date.now()
    try {
      // Authorization com superuser token: o header próprio NÃO chega às
      // rotas /backend/v1/* por chamada interna (medido com ?diag=1).
      const headers = { 'Content-Type': 'application/json' }
      if (superToken) headers.Authorization = superToken
      if (segredo) headers['x-pge-cron-secret'] = segredo
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: headers,
        timeout: 240,
      })
      return {
        rotulo: rotulo,
        status: r.statusCode,
        ms: Math.round(Date.now() - t0),
      }
    } catch (err) {
      return {
        rotulo: rotulo,
        status: 'ERR',
        ms: Math.round(Date.now() - t0),
        erro: String(err).slice(0, 120),
      }
    }
  }

  const resultados = []
  const metricas = ['faturamento', 'cmv', 'quantidade']
  if (alvo === 'comercial' || alvo === 'tudo') {
    for (let k = 0; k < metricas.length; k++) {
      resultados.push(
        chamar(
          base +
            '/backend/v1/varejo/canais?ano=' +
            ano +
            '&mes=' +
            mes +
            '&metrica=' +
            metricas[k] +
            '&forcar=1',
          'canais ' + metricas[k],
        ),
      )
    }
  }
  if (alvo === 'quebra' || alvo === 'tudo') {
    resultados.push(
      chamar(base + '/backend/v1/varejo/quebra?ano=' + ano + '&mes=' + mes + '&forcar=1', 'quebra'),
    )
  }

  let ok = 0
  for (const r of resultados) if (r.status === 200) ok++

  try {
    console.log(
      '[aquecer-agora] ' +
        ano +
        '/' +
        mes +
        ' alvo=' +
        alvo +
        ' ok=' +
        ok +
        '/' +
        resultados.length,
    )
  } catch (_) {}

  return e.json(200, {
    ok: ok === resultados.length,
    periodo: ano + '/' + mes,
    base: base,
    ok_count: ok,
    total: resultados.length,
    resultados: resultados,
    // diagnóstico: o que a rota de destino vê quando chamada daqui
    diag_destino: String(q.destino_diag || '') === '1' ? resultados : undefined,
  })
})
