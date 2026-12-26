/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// BOOK CASAFRUTI — P5 · CRON DAS 06:00 BRT
//
// Roda às 09:00 UTC = 06:00 BRT (o fuso do projeto é UTC-3, fixado pelo dono).
//
// O QUE ELE FAZ, EM ORDEM
//  1. lê a configuração; se o book está desligado, sai em silêncio;
//  2. calcula a data-alvo: D-1 em BRT (o book é sempre do dia anterior);
//  3. se o dia ainda não foi calculado, chama a rota de cálculo pelo host
//     interno — a mesma rota que a tela usa, sem duplicar régua;
//  4. envia pelo caminho da P5 (idempotente: rodar duas vezes não duplica);
//  5. grava o resultado em `sankhya_cache` para a tela poder mostrar a última
//     execução sem precisar ler log de servidor.
//
// POR QUE CHAMAR A ROTA EM VEZ DE RECALCULAR AQUI: régua duplicada é a causa
// mais comum de número divergente entre telas neste projeto. O cron não tem
// cálculo próprio.
// ============================================================================
cronAdd('book_casafruti_envio_diario', '0 9 * * *', () => {
  const log = function (m) {
    try {
      console.log('[book-p5] ' + m)
    } catch (_) {}
  }

  // 1) configuração
  let cfg = null
  try {
    cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
  } catch (_) {
    log('sem configuração do Book; nada a fazer')
    return
  }
  if (!cfg.getBool('ativo')) {
    log('Book desligado na configuração; nada a fazer')
    return
  }

  // 2) D-1 em BRT
  const agora = new Date(Date.now() - 3 * 3600 * 1000)
  const alvo = new Date(
    Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate() - 1),
  )
  const p2 = function (n) {
    return ('0' + n).slice(-2)
  }
  const data =
    alvo.getUTCFullYear() + '-' + p2(alvo.getUTCMonth() + 1) + '-' + p2(alvo.getUTCDate())

  /**
   * HOST INTERNO — o domínio público NÃO serve /backend/v1 (devolve o HTML da
   * SPA) e 127.0.0.1:8090 não é alcançável de dentro do container (medido no
   * projeto). O padrão que funciona em produção é o mesmo de
   * `casafruti_desempenho_cron`: segredo `PGE_INTERNAL_URL` e, se faltar,
   * derivar `<cloud>.shrd01.internal.goskip.dev` do appURL.
   */
  let base = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
  if (!base || base.indexOf('http') !== 0) {
    base = ''
    try {
      const host = String(($app.settings().meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9-]+)\.goskip\.app$/i)
      if (m) base = 'https://' + m[1] + '.shrd01.internal.goskip.dev'
    } catch (_) {}
  }
  if (!base) {
    log('não consegui derivar o host interno; abortando')
    return
  }

  const token = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  if (!token) {
    log('sem PB_SUPERUSER_TOKEN; abortando')
    return
  }
  const chamar = function (metodo, caminho, corpo) {
    const r = $http.send({
      url: base + caminho,
      method: metodo,
      headers: { Authorization: token, 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : '',
      timeout: 180,
    })
    let j = {}
    try {
      j = JSON.parse(r.raw || '{}')
    } catch (_) {
      j = { raw: String(r.raw || '').slice(0, 200) }
    }
    return { status: r.statusCode, corpo: j }
  }

  // 3) garante o cálculo do dia
  let calculado = false
  try {
    const st = chamar('GET', '/backend/v1/casafruti/book-p2?data=' + data)
    calculado = st.status === 200
  } catch (_) {}
  if (!calculado) {
    const r = chamar('POST', '/backend/v1/casafruti/book-p2/calcular', {
      data: data,
      justificativa: 'Cron diário do Book (06:00 BRT)',
    })
    if (r.status !== 200 && r.status !== 201) {
      log(
        'falha ao calcular ' +
          data +
          ': HTTP ' +
          r.status +
          ' ' +
          JSON.stringify(r.corpo).slice(0, 200),
      )
      gravarMarca(data, 'falhou', 'cálculo: HTTP ' + r.status)
      return
    }
    calculado = true
  }

  // 4) envia (idempotente)
  const env = chamar('POST', '/backend/v1/casafruti/book-p5/enviar', { data: data })

  // 5) marca para a tela
  gravarMarca(
    data,
    env.status === 200 && env.corpo.falharam === 0 ? 'ok' : 'parcial',
    'HTTP ' +
      env.status +
      ' · enviados ' +
      (env.corpo.enviados || 0) +
      ' · pulados ' +
      (env.corpo.pulados || 0) +
      ' · falharam ' +
      (env.corpo.falharam || 0) +
      ' · status ' +
      (env.corpo.status_dia || '?'),
  )
  log('dia ' + data + ' processado: ' + JSON.stringify(env.corpo).slice(0, 240))

  function gravarMarca(dia, estado, detalhe) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      const chave = 'book_p5_cron'
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (!rec) rec = new Record(col)
      rec.set('chave', chave)
      // campos reais de sankhya_cache: chave, payload (json), gerado_em, status
      rec.set('payload', {
        dia: dia,
        detalhe: detalhe,
        quando_utc: new Date().toISOString(),
        quando_br: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
      })
      rec.set('gerado_em', new Date(Date.now() - 3 * 3600 * 1000).toISOString())
      rec.set('status', estado)
      $app.save(rec)
    } catch (err) {
      log('não gravei a marca do cron: ' + String(err).slice(0, 120))
    }
  }
})
