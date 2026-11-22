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
// Chama as PRÓPRIAS rotas com `forcar=1` (HTTP interno). A rota continua
// sendo a única fonte da lógica: este hook não recalcula nada, só "pede" e
// deixa a rota gravar em `sankhya_cache`.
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
// Os 3 meses mais recentes por rodada (mês corrente, -1, -2), nas três
// métricas de canais + a quebra. Rodando de hora em hora, em 4 rodadas o
// ano inteiro está quente. Limite de 3 meses porque o pior caso medido é
// 228 s e o cron não deve ficar pendurado.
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
  let projetoBase = ''
  try {
    const s = $app.settings()
    const host = String((s.meta && s.meta.appURL) || '').replace(/\/$/, '')
    if (host && host.indexOf('http') === 0) projetoBase = host
  } catch (_) {}

  if (!projetoBase) {
    log('sem appURL configurado — nada a fazer')
    return
  }

  let segredo = ''
  try {
    segredo = String($secrets.get('PGE_PROXY_SECRET') || '')
  } catch (_) {}
  if (!segredo) {
    log('PGE_PROXY_SECRET ausente — nao consigo autenticar como servico')
    return
  }

  // ------------------------------------------------------------------
  // MESES ALVO: corrente, -1 e -2
  // ------------------------------------------------------------------
  const agora = new Date()
  const anoAtual = agora.getUTCFullYear()
  const mesAtual = agora.getUTCMonth() + 1

  const alvos = []
  for (let i = 0; i < 3; i++) {
    let m = mesAtual - i
    let a = anoAtual
    while (m < 1) {
      m += 12
      a -= 1
    }
    alvos.push({ ano: a, mes: m })
  }

  const chamar = function (url, rotulo) {
    const t0 = Date.now()
    try {
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: {
          'x-pge-cron-secret': segredo,
          'Content-Type': 'application/json',
        },
        // 240 s: o pior caso medido foi 228 s. O cron tem folga.
        timeout: 240,
      })
      const ms = Date.now() - t0
      log(rotulo + ' -> HTTP ' + r.statusCode + ' em ' + Math.round(ms) + 'ms')
      return r.statusCode === 200
    } catch (e) {
      log(rotulo + ' EXCECAO em ' + Math.round(Date.now() - t0) + 'ms: ' + String(e).slice(0, 100))
      return false
    }
  }

  let ok = 0
  let erro = 0

  for (let i = 0; i < alvos.length; i++) {
    const ano = alvos[i].ano
    const mes = alvos[i].mes
    const base = projetoBase + '/backend/v1/varejo/canais?ano=' + ano + '&mes=' + mes + '&metrica='

    const metricas = ['faturamento', 'cmv', 'quantidade']
    for (let k = 0; k < metricas.length; k++) {
      if (chamar(base + metricas[k] + '&forcar=1', 'canais ' + ano + '/' + mes + ' ' + metricas[k]))
        ok++
      else erro++
    }

    const urlQ = projetoBase + '/backend/v1/varejo/quebra?ano=' + ano + '&mes=' + mes + '&forcar=1'
    if (chamar(urlQ, 'quebra ' + ano + '/' + mes)) ok++
    else erro++
  }

  log('rodada concluida: ok=' + ok + ' erro=' + erro)
})
