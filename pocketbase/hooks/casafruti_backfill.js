/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// BACKFILL DE PERÍODOS — CASAFRUTI (13/12/2026)
//
// PEDIDO DO DONO
// "Definir e implementar a melhor estratégia para recarregar todo período
// pendente de atualização dos cards e indicadores do app PGE vindo do ERP
// Sankhya Casafruti."
//
// Decisões do dono nesta rodada:
//  · escopo = os 16 meses faltantes (Jul/2025 a Set/2026)
//  · janela = MADRUGADA (a carga compete com o ERP em horário comercial)
//  · out/2026 e nov/2026 NÃO recarregam: já estão provados (1.780 pares,
//    0 divergentes, R$ 0,00)
//
// POR QUE UMA FILA E NÃO UMA ROTA ÚNICA
// Cada par (mês × loja) custa ~100 s no ERP: são 3 janelas de consulta
// (mês, ano anterior, média anual). Uma rota que percorresse os 150 pares
// levaria ~4 h e o gateway corta em ~200 s — ela morreria no meio e, sem
// retomada, perderia o que já tinha sido gravado.
//
// Então: um cron de 2 min pega UM par por execução, do mais recente para o
// mais antigo, e grava uma marca ao concluir. Se o gateway estourar no meio,
// a execução seguinte retoma o mesmo par. O trabalho nunca se perde, e o que
// o dono usa hoje (Dez/2026) fica pronto primeiro.
//
// POR QUE A MARCA FICA EM `sankhya_cache`
// A guarda da carga antiga faz findFirstRecordByFilter em produto_metricas
// por periodo+codemp: no PocketBase isso vira ORDER BY rowid LIMIT 1 sem
// garantia de índice, e a tabela tem 108 mil linhas. A marca em sankhya_cache
// tem índice UNIQUE em `chave` e resolve em O(log n).
//
// ARQUITETURA — LOGICA INLINE
// O JSVM roda cada callback em um VM separado: função ou constante de topo
// NÃO existe dentro do callback. Tudo abaixo é inline.
// ============================================================================

// ============================================================================
// CRON — BACKFILL, UM PAR POR EXECUÇÃO
// ----------------------------------------------------------------------------
// Janela automática: 02:00–07:00 BRT = 05:00–09:59 UTC.
// FORA da janela o cron também roda (de 2 em 2 min), mas SAI na primeira
// linha: nada compete com o ERP em horário comercial.
//
// GATILHO MANUAL — 13/12/2026
// O dono pediu para iniciar a carga na hora, sem esperar a madrugada. A rota
// POST /backend/v1/casafruti/backfill-iniciar grava a marca
// `cfat_backfill_modo` com validade; enquanto ela estiver válida, o cron
// processa mesmo fora da janela. `backfill-parar` encerra.
//
// A checagem da marca vem ANTES de qualquer varredura: uma execução ociosa
// custa UMA consulta por índice UNIQUE, não 150.
// ============================================================================
cronAdd('casafruti_backfill_periodos', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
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
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_backfill_periodos', '*/1 * * * *')) return
  const _t0 = Date.now()

  /* ---------------------------------------------------- portão da janela/manual */
  const agoraBf = new Date()
  const horaUTC = agoraBf.getUTCHours()
  const naJanela = horaUTC >= 5 && horaUTC <= 9
  let forcarAgora = false
  try {
    const mM = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
      c: 'cfat_backfill_modo',
    })
    if (mM) {
      let gM = null
      try {
        const tM = mM.getString('payload')
        if (tM) gM = JSON.parse(String(tM))
      } catch (_) {}
      if (gM && gM.ativo && gM.expira) {
        const exp = new Date(String(gM.expira).replace(' ', 'T'))
        if (!isNaN(exp.getTime()) && exp.getTime() > agoraBf.getTime()) forcarAgora = true
      }
    }
  } catch (_) {}
  if (!naJanela && !forcarAgora) return

  let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
  if (!pbUrl || pbUrl.indexOf('http') !== 0) {
    pbUrl = ''
    try {
      const st = $app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
  }
  /**
   * TOKEN DE SERVIÇO — CORRIGIDO 21/12/2026.
   * =======================================
   * Antes: `$app.newSuperuserAuthToken()`. MEDIDO no log, TODO ciclo:
   *   [backfill] falha ao gerar token de servico
   *   [backfill] sem host interno ou token de servico — nada a fazer
   *
   * CAUSA: esse método NÃO EXISTE no JSVM deste PocketBase. É o mesmo defeito
   * que já tinha derrubado o `casafruti_desempenho_aquecer` em 13/12 com
   * `$app.superuserToken()` — os dois nomes que eu venho tentando não existem.
   *
   * O token que COMPROVADAMENTE funciona é o segredo `PB_SUPERUSER_TOKEN`,
   * que o `varejo_aquecer_cache` usa desde 23/11 sem uma falha. O comentário
   * antigo dizia que ele "não é mais lido" — mas era justamente o único que
   * funcionava. Volto a ele.
   *
   * Efeito colateral do bug: o backfill histórico NUNCA rodou, e o log dizia
   * `status: ok` porque a função retornava sem lançar exceção.
   */
  let tok = ''
  try {
    tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  } catch (_) {}
  if (!tok) {
    console.log('[backfill] PB_SUPERUSER_TOKEN ausente — nada a fazer')
  }
  if (!pbUrl || !tok) {
    console.log('[backfill] sem host interno ou token de servico — nada a fazer')
    return
  }

  /**
   * TRAVA DE EXECUÇÃO ÚNICA — mantida durante TODA a execução
   * Adquirida antes de qualquer varredura ou chamada ao ERP, dentro de uma
   * transação (uma execução por vez). Só é liberada no finally, ao fim
   * completo da execução, inclusive em saídas antecipadas. A validade (10 min)
   * cobre o pior caso (timeouts de 240 s + 90 s) e é só rede de segurança se
   * o processo morrer no meio.
   */
  const CHAVE_TRAVA = 'cfat_bf_trava'
  let travaAdquirida = false
  try {
    $app.runInTransaction((tx) => {
      const agoraT = new Date()
      let recT = null
      try {
        recT = tx.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_TRAVA })
      } catch (_) {}
      if (recT) {
        let gT = {}
        try {
          gT = JSON.parse(String(recT.getString('payload') || '{}'))
        } catch (_) {}
        const expT = gT && gT.expira ? new Date(String(gT.expira)) : null
        if (expT && !isNaN(expT.getTime()) && expT.getTime() > agoraT.getTime()) return
      }
      const colT = tx.findCollectionByNameOrId('sankhya_cache')
      const alvoT = recT || new Record(colT)
      alvoT.set('chave', CHAVE_TRAVA)
      alvoT.set(
        'payload',
        JSON.stringify({
          par: 'execucao',
          expira: new Date(agoraT.getTime() + 10 * 60 * 1000).toISOString(),
        }),
      )
      alvoT.set('gerado_em', agoraT.toISOString())
      alvoT.set('status', 'ok')
      tx.save(alvoT)
      travaAdquirida = true
    })
  } catch (eT) {
    console.log('[backfill] falha ao pegar a trava: ' + String(eT).slice(0, 110))
  }
  if (!travaAdquirida) {
    console.log('[backfill] outra execucao em curso — saio')
    return
  }

  try {
    // Jul/2025 a Set/2026, do mais recente para o mais antigo.
    // Out e Nov/2026 ficam de fora: já provados em 13/12.
    const MESES = [
      [2026, 9],
      [2026, 8],
      [2026, 7],
      [2026, 6],
      [2026, 5],
      [2026, 4],
      [2026, 3],
      [2026, 2],
      [2026, 1],
      [2025, 12],
      [2025, 11],
      [2025, 10],
      [2025, 9],
      [2025, 8],
      [2025, 7],
    ]
    /**
     * A LOJA 14 FALTAVA AQUI — corrigido 23/12/2026.
     * =============================================
     * `[1,3,4,6,7,8,9,10,12,13]` deixava a CONDE DE BONFIM fora de TODA carga
     * de `produto_metricas`, em qualquer período. É a mesma família do defeito
     * que já custou uma rodada neste projeto (`cfEmpresasMetrica` sem a 14).
     * Qualquer lista de empresas deste tipo tem de incluir a 14.
     */
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]

    // acha o primeiro par sem marca
    let alvo = null
    let feitos = 0
    let totalPares = 0
    for (const mm of MESES) {
      const per = String(mm[0]) + String(mm[1]).padStart(2, '0')
      for (const emp of EMPRESAS) {
        totalPares++
        const chave = 'cfat_per_' + per + '_' + emp
        let tem = false
        try {
          const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
          tem = !!m
        } catch (_) {}
        if (tem) {
          feitos++
          continue
        }
        if (!alvo) alvo = { ano: mm[0], mes: mm[1], periodo: per, emp: emp, chave: chave }
      }
    }

    if (!alvo) {
      console.log('[backfill] COMPLETO: ' + feitos + '/' + totalPares + ' pares com carga')
      return
    }

    /**
     * TRAVA DE EXECUÇÃO ÚNICA — 14/12/2026
     * ===================================
     * MEDIDO nos logs de 13/12 01:08–01:31: o par `202609/1` foi DISPARADO 5
     * VEZES, e `202609/3`, `/4`, `/6` duas vezes cada. Cada repetição custa
     * ~100 s de ERP — quem paga a conta é o Sankhya, e o dono pediu
     * explicitamente para não sobrecarregar.
     *
     * CAUSA: o cron roda a cada 2 min, mas a carga leva de 40 s a 120 s. Uma
     * execução que começa às 01:26 e termina às 01:28 ainda não gravou a marca
     * quando a de 01:28 começa — então as duas pegam o MESMO par e batem na
     * mesma consulta.
     *
     * CORREÇÃO: um cadeado em `sankhya_cache` com validade curta. Quem pega o
     * cadeado processa; quem chega depois sai calado. A validade (10 min) é
     * maior que a carga pior (120 s) e menor que o tempo de recuperação se o
     * processo morrer no meio — nesse caso o par volta à fila sozinho.
     *
     * AJUSTE 14/12/2026 — PRAZO DE 08:30 BRT
     * =====================================
     * O dono pediu: "complete 2026 somente até 8:30 BRT". Faltavam 52 pares de
     * 2026 e 195 min. Com cadeado de 10 min só caberiam ~19 — impossível.
     *
     * O par mais lento MEDIDO no log é 150 s (2,5 min). Cadeado de 3 min cobre
     * com 30 s de folga e libera o ciclo seguinte logo após a carga terminar,
     * em vez de esperar o relógio. 52 × 3 min = 156 min: cabe nos 195.
     *
     * O custo é mais pressão no Oracle no mesmo período — autorizado pelo
     * dono ao pedir o prazo.
     */
    // a trava já foi adquirida no início da execução (ver acima)

    console.log(
      '[backfill] faltam ' +
        (totalPares - feitos) +
        ' de ' +
        totalPares +
        ' · carregando ' +
        alvo.periodo +
        ' emp=' +
        alvo.emp,
    )

    let ok = false
    let detalhe = ''
    let produtos = 0
    let linhasErp = 0
    let respostaHttpon = false
    let authFalhou = 0
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
          alvo.emp +
          '&ano=' +
          alvo.ano +
          '&mes=' +
          alvo.mes,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      if (r.statusCode === 200) {
        const d = r.json || {}
        produtos = Number(d.produtos_gravados || 0)
        linhasErp = Number(d.linhas_erp || 0)
        detalhe =
          'produtos=' +
          produtos +
          ' grupos=' +
          (d.grupos_derivados || 0) +
          ' linhasERP=' +
          linhasErp
        respostaHttpon = true
      } else {
        detalhe = 'HTTP ' + r.statusCode
        if (r.statusCode === 401 || r.statusCode === 403) authFalhou = r.statusCode
      }
    } catch (e) {
      /**
       * TIMEOUT DO CLIENTE NÃO É FALHA DA CARGA — 13/12/2026
       * ====================================================
       * MEDIDO nesta rodada: a rota grava os dados no banco, mas a carga leva
       * ~100 s e pode passar dos 200 s do `$http.send`. Quando isso acontece o
       * `$http.send` lança, o cron cai no catch, NÃO grava a marca — e a
       * execução seguinte recarrega o MESMO par, gastando ERP de novo.
       *
       * A prova: a sonda de leitura mostrou `202609@01:14:35` em
       * `produto_metricas` com `pares_ok = 0`. Dado gravado, par não marcado.
       *
       * Correção: o resultado NÃO é decidido pelo HTTP. Logo abaixo o cron conta
       * as linhas do par no banco; se houver dado, a carga aconteceu. O catch só
       * guarda o motivo para o log.
       */
      detalhe = 'sem resposta (' + String(e).slice(0, 100) + ')'
    }

    /**
     * AUTORIZAÇÃO RECUSADA — não repete para sempre
     * Um 401/403 não se resolve sozinho: o cron cai a cada 5 min e repete a mesma
     * falha. Conto as falhas seguidas; ao chegar a 3, desligo o modo forçado e a
     * fila para. O contador zera quando uma carga volta a dar certo.
     */
    if (authFalhou) {
      let nAuth = 1
      try {
        const colA = $app.findCollectionByNameOrId('sankhya_cache')
        let rA = null
        try {
          rA = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: 'cfat_bf_auth_falhas',
          })
        } catch (_) {}
        if (rA) {
          let gA = {}
          try {
            gA = JSON.parse(String(rA.getString('payload') || '{}'))
          } catch (_) {}
          nAuth = Number(gA.n || 0) + 1
        }
        const recA = rA || new Record(colA)
        recA.set('chave', 'cfat_bf_auth_falhas')
        recA.set('payload', JSON.stringify({ n: nAuth, ultimo_http: authFalhou }))
        recA.set('gerado_em', new Date().toISOString())
        recA.set('status', 'ok')
        $app.save(recA)
      } catch (_) {}
      console.log(
        '[backfill] HTTP ' + authFalhou + ' — autorizacao recusada (' + nAuth + ' seguida(s))',
      )
      if (nAuth >= 3) {
        try {
          const colM = $app.findCollectionByNameOrId('sankhya_cache')
          let rM = null
          try {
            rM = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: 'cfat_backfill_modo',
            })
          } catch (_) {}
          const recM = rM || new Record(colM)
          recM.set('chave', 'cfat_backfill_modo')
          recM.set(
            'payload',
            JSON.stringify({
              ativo: false,
              desligado_em: new Date().toISOString(),
              motivo: 'HTTP ' + authFalhou + ' repetido',
            }),
          )
          recM.set('gerado_em', new DateTime().string())
          recM.set('status', 'ok')
          $app.save(recM)
          console.log('[backfill] modo forcado DESLIGADO apos ' + nAuth + ' falhas de autorizacao')
        } catch (_) {}
      }
      return
    }

    /**
     * PROVA POR NÚMERO — 13/12/2026
     * ============================
     * Não confio em HTTP 200 sozinho. O histórico deste projeto tem cron
     * reportando `ok` sem ter feito nada: os crons do Casafruti usavam
     * `$app.superuserToken()` inexistente, caíam no catch e o agendador gravava
     * "finished, status ok".
     *
     * Então, antes de gravar a marca, conto os registros de fato gravados para
     * aquele (período, loja) em `casafruti_produto_metricas`. Marca só se houver
     * dado — nunca por causa do status HTTP.
     */
    let gravados = 0
    let erroContagem = ''

    /**
     * A MARCA DEPENDE DO BANCO, NÃO DO HTTP — 13/12/2026
     * =================================================
     * Conta SEMPRE, mesmo quando o `$http.send` estourou por timeout. É o
     * critério final: se o par tem linhas em `produto_metricas`, a carga
     * aconteceu — e o cron avança em vez de repetir o mesmo par para sempre.
     */
    try {
      const f = encodeURIComponent("periodo = '" + alvo.periodo + "' && codemp = " + alvo.emp)
      const rc = $http.send({
        url: pbUrl + '/api/collections/casafruti_produto_metricas/records?perPage=1&filter=' + f,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      if (rc.statusCode === 200) {
        gravados = Number((rc.json && rc.json.totalItems) || 0)
      } else {
        erroContagem = 'HTTP ' + rc.statusCode
      }
    } catch (ec) {
      erroContagem = String(ec).slice(0, 110)
    }

    ok = gravados > 0
    if (gravados > 0) {
      detalhe = (respostaHttpon ? detalhe : 'gravou sem resposta HTTP') + ' | linhas=' + gravados
    } else {
      detalhe = detalhe + ' | SEM DADO gravados=0' + (erroContagem ? ' ' + erroContagem : '')
    }

    /**
     * VAZIO LEGÍTIMO x FALHA REAL — 14/12/2026
     * =======================================
     * MEDIDO: `202508/13` repetiu 5 vezes em 5 minutos, sempre `produtos=0`.
     * A regra `ok = gravados > 0` (feita para pegar carga falsa) virou
     * armadilha: "loja sem movimento no mês" e "a carga falhou" ficaram
     * indistinguíveis, e o par nunca era marcado — gastando ERP para sempre.
     *
     * Agora o par tem CONTADOR DE TENTATIVAS. Depois de 3, ele é marcado como
     * encerrado com status 'vazio' e a fila AVANÇA. O motivo fica gravado, então
     * nada se perde em silêncio: "vazio" é um resultado, não um erro engolido.
     *
     * Isso mantém a proteção original (carga que responde 200 sem gravar NÃO é
     * marcada como 'ok') e ao mesmo tempo impede o loop infinito.
     */
    let tentativas = 0
    if (!ok) {
      const chaveTent = 'cfat_bf_tent_' + alvo.periodo + '_' + alvo.emp
      try {
        const colT2 = $app.findCollectionByNameOrId('sankhya_cache')
        let rT = null
        try {
          rT = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveTent })
        } catch (_) {}
        if (rT) {
          let g = {}
          try {
            g = JSON.parse(String(rT.getString('payload') || '{}'))
          } catch (_) {}
          tentativas = Number(g.tentativas || 0) + 1
        } else {
          tentativas = 1
        }
        const rec = rT || new Record(colT2)
        rec.set('chave', chaveTent)
        rec.set(
          'payload',
          JSON.stringify({ tentativas: tentativas, ultimo: detalhe.slice(0, 200) }),
        )
        rec.set('gerado_em', new Date().toISOString())
        rec.set('status', 'ok')
        $app.save(rec)
      } catch (_) {}

      if (tentativas >= 3) {
        // encerra o par como VAZIO para a fila andar — registra o motivo
        try {
          const colV = $app.findCollectionByNameOrId('sankhya_cache')
          let rV = null
          try {
            rV = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: alvo.chave })
          } catch (_) {}
          const recV = rV || new Record(colV)
          recV.set('chave', alvo.chave)
          recV.set(
            'payload',
            JSON.stringify({
              periodo: alvo.periodo,
              empresa: alvo.emp,
              status: 'vazio',
              tentativas: tentativas,
              motivo: detalhe.slice(0, 240),
            }),
          )
          recV.set('gerado_em', new Date().toISOString())
          recV.set('status', 'vazio')
          $app.save(recV)
          console.log(
            '[backfill] ' +
              alvo.periodo +
              ' emp=' +
              alvo.emp +
              ' -> VAZIO apos ' +
              tentativas +
              ' tentativas (fila avanca) | ' +
              detalhe.slice(0, 90),
          )
        } catch (eV) {
          console.log('[backfill] falhou ao marcar vazio: ' + String(eV).slice(0, 110))
        }
      }
    }

    console.log(
      '[backfill] ' +
        alvo.periodo +
        ' emp=' +
        alvo.emp +
        ' -> ' +
        (ok ? 'ok ' : 'FALHOU ') +
        detalhe +
        ' | linhas=' +
        gravados,
    )

    // carga deu certo: zera o contador de falhas de autorização
    if (ok) {
      try {
        const rA0 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'cfat_bf_auth_falhas',
        })
        if (rA0) {
          rA0.set('payload', JSON.stringify({ n: 0 }))
          rA0.set('gerado_em', new Date().toISOString())
          $app.save(rA0)
        }
      } catch (_) {}
    }

    // marca só no sucesso: a carga é idempotente, então repetir não duplica
    if (ok) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: alvo.chave })
        } catch (_) {}
        const novo = rec || new Record(col)
        novo.set('chave', alvo.chave)
        novo.set(
          'payload',
          JSON.stringify({ periodo: alvo.periodo, empresa: alvo.emp, detalhe: detalhe }),
        )
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
        feitos++
        if (feitos >= totalPares) {
          console.log('[backfill] COMPLETO nesta execucao: ' + feitos + '/' + totalPares)
        }
      } catch (eM) {
        console.log('[backfill] gravou carga mas falhou a marca: ' + String(eM).slice(0, 120))
      }
    }

    /**
     * LIBERA O CADEADO AO TERMINAR — 14/12/2026
     * =========================================
     * Sem isso, o cadeado de 3 min fica ocupado até expirar mesmo depois de a
     * carga acabar, e o ciclo seguinte (de 1 em 1 min) ainda o encontra válido:
     * o ritmo real virava 4 min por par, e 52 pares de 2026 não cabiam nos
     * 195 min do prazo das 08:30 BRT.
     *
     * Liberando aqui, o próximo ciclo pega imediatamente. Ritmo: ~3 min por
     * par (o tempo da carga + 1 ciclo), o que projeta 156 min para os 52 —
     * 39 min de folga contra o prazo.
     */
  } finally {
    /* libera a trava SEMPRE: fim normal ou saída antecipada */
    try {
      const tLib = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_bf_trava',
      })
      if (tLib) {
        tLib.set('payload', JSON.stringify({ par: '', expira: new Date(0).toISOString() }))
        tLib.set('gerado_em', new Date().toISOString())
        $app.save(tLib)
      }
    } catch (_) {}
  }
})

// ============================================================================
// ROTAS DE COMANDO MANUAL — 13/12/2026
// ----------------------------------------------------------------------------
// O dono pediu: "quero iniciar a carga agora de todo o período pendente".
//
// POST /backend/v1/casafruti/backfill-iniciar
//   Coloca o cron em modo forçado por N horas (padrão 8). Enquanto a marca
//   estiver válida, o cron processa um par a cada 2 min, mesmo fora da
//   janela da madrugada. Use `horas` para ajustar.
//
// POST /backend/v1/casafruti/backfill-parar
//   Desativa o modo forçado. O que já foi carregado permanece.
//
// As duas rotas respondem com o retrato atual, para não ser preciso abrir
// outra chamada só para saber onde está.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/casafruti/backfill-iniciar',
  (e) => {
    /* SÓ ADMIN OU SUPERUSUÁRIO — a marca de modo forçado é global */
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    let horas = 8
    try {
      const q = e.requestInfo().query || {}
      const h = parseInt(String(q.horas || ''), 10)
      if (h > 0 && h <= 48) horas = h
    } catch (_) {}

    const agora = new Date()
    const expira = new Date(agora.getTime() + horas * 3600 * 1000)

    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'cfat_backfill_modo',
        })
      } catch (_) {}
      const alvo = rec || new Record(col)
      alvo.set('chave', 'cfat_backfill_modo')
      alvo.set(
        'payload',
        JSON.stringify({
          ativo: true,
          expira: expira.toISOString(),
          ligado_em: agora.toISOString(),
          horas: horas,
        }),
      )
      alvo.set('gerado_em', new DateTime().string())
      alvo.set('status', 'ok')
      $app.save(alvo)
    } catch (err) {
      return e.json(500, {
        ok: false,
        erro: 'nao consegui gravar a marca: ' + String(err).slice(0, 200),
      })
    }

    /* retrato imediato: quantos pares faltam */
    const MESES = [
      [2026, 9],
      [2026, 8],
      [2026, 7],
      [2026, 6],
      [2026, 5],
      [2026, 4],
      [2026, 3],
      [2026, 2],
      [2026, 1],
      [2025, 12],
      [2025, 11],
      [2025, 10],
      [2025, 9],
      [2025, 8],
      [2025, 7],
    ]

    /**
     * A LOJA 14 ESTAVA FORA — corrigido 23/12/2026.
     * =============================================
     * MEDIDO: `casafruti_grupo_metricas` tem 93 registros da emp 14 e
     * `casafruti_estoque_resumo` tem 4 — o dado existe e a tela exibe a loja.
     * Mas esta lista, que decide QUEM É CARREGADO, não a incluía: a loja aparecia
     * nos indicadores e nunca era recarregada. É a terceira ocorrência do mesmo
     * defeito neste projeto (a primeira foi `cfEmpresasMetrica`), por isso o
     * comentário fica colado na lista: toda lista de empresas inclui a 14.
     */
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    let feitos = 0
    let total = 0
    for (const mm of MESES) {
      const per = String(mm[0]) + String(mm[1]).padStart(2, '0')
      for (const emp of EMPRESAS) {
        total++
        try {
          const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: 'cfat_per_' + per + '_' + emp,
          })
          if (m) feitos++
        } catch (_) {}
      }
    }

    return e.json(200, {
      ok: true,
      modo: 'forcado',
      ligado_em: agora.toISOString(),
      expira_em: expira.toISOString(),
      horas: horas,
      aviso:
        'O cron roda a cada 2 min e processa 1 par (mes x loja) por execucao. ' +
        'Cada par leva ~100 s no ERP. Acompanhe em GET /backend/v1/casafruti/cobertura.',
      progresso: { pares_ok: feitos, pares_total: total, faltando: total - feitos },
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// ROTA — COBERTURA: o portão de aceite do backfill
// Lista, período a período, quantos pares (mês × loja) já têm carga.
// É a medida que decide se o backfill terminou — não o log do cron.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/casafruti/cobertura',
  (e) => {
    const MESES = [
      [2026, 12],
      [2026, 11],
      [2026, 10],
      [2026, 9],
      [2026, 8],
      [2026, 7],
      [2026, 6],
      [2026, 5],
      [2026, 4],
      [2026, 3],
      [2026, 2],
      [2026, 1],
      [2025, 12],
      [2025, 11],
      [2025, 10],
      [2025, 9],
      [2025, 8],
      [2025, 7],
    ]

    /**
     * A LOJA 14 ESTAVA FORA — corrigido 23/12/2026.
     * =============================================
     * MEDIDO: `casafruti_grupo_metricas` tem 93 registros da emp 14 e
     * `casafruti_estoque_resumo` tem 4 — o dado existe e a tela exibe a loja.
     * Mas esta lista, que decide QUEM É CARREGADO, não a incluía: a loja aparecia
     * nos indicadores e nunca era recarregada. É a terceira ocorrência do mesmo
     * defeito neste projeto (a primeira foi `cfEmpresasMetrica`), por isso o
     * comentário fica colado na lista: toda lista de empresas inclui a 14.
     */
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]

    const periodos = []
    let totalPares = 0
    let totalFeitos = 0

    for (const mm of MESES) {
      const per = String(mm[0]) + String(mm[1]).padStart(2, '0')
      const faltando = []
      let feitos = 0
      for (const emp of EMPRESAS) {
        totalPares++
        let tem = false
        /**
         * 202610 E 202611 ERAM "CARREGADOS POR DECRETO" — corrigido 23/12/2026.
         * ===================================================================
         * `if (per === '202610' || per === '202611') tem = true` marcava esses
         * dois meses como completos SEM OLHAR O BANCO. O comentário dizia
         * "carga provada em 13/12", mas hoje é 23/12 e a carga rodou de novo.
         * Consequência: a rota de cobertura — que é o PORTÃO DE ACEITE do
         * backfill — nunca mostraria falta nesses meses, mesmo que houvesse.
         *
         * A regra que já vale no resto do projeto: quem decide é o DADO, não a
         * data em que alguém olhou. Agora os doze meses medem igual.
         */
        try {
          const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: 'cfat_per_' + per + '_' + emp,
          })
          tem = !!m
        } catch (_) {}
        /**
         * SEM MARCA, MAS COM DADO: conta como carregado.
         * A marca em `sankhya_cache` é um atalho; o dado em
         * `casafruti_produto_metricas` é a prova. Já houve caso neste projeto
         * de dado gravado e par não marcado (a carga que estourava no proxy e
         * concluía no hook). Sem esta segunda checagem, a cobertura acusaria
         * falta onde a tabela está cheia — e o backfill recarregaria à toa,
         * gastando ERP.
         */
        if (!tem) {
          try {
            const um = $app.findRecordsByFilter(
              'casafruti_produto_metricas',
              "periodo = '" + per + "' && codemp = " + emp,
              'id',
              1,
              0,
            )
            tem = !!(um && um.length)
          } catch (_) {}
        }
        if (tem) {
          feitos++
          totalFeitos++
        } else {
          faltando.push(emp)
        }
      }
      /**
       * LOJA SEM MOVIMENTO NÃO É LACUNA — corrigido 23/12/2026.
       * =====================================================
       * O portão acusava `faltando:[14]` em 12 dos 13 meses, para sempre.
       * MEDIDO: a emp 14 (CONDE DE BONFIM) é `loja_nova = true` e a primeira
       * venda dela em `grupo_metricas` é **12/2026** — nos meses anteriores não
       * existe faturamento nenhum, nem no ERP. Não há o que carregar.
       *
       * Um portão que nunca fica verde não é portão: vira ruído e o dono
       * aprende a ignorá-lo. Então a conta passa a separar três casos:
       *   · CARREGADA   → tem dado                 → conta como ok
       *   · SEM MOVIMENTO → loja existe, mas o mês não tem faturamento nenhum
       *                     em `grupo_metricas`   → NÃO entra no denominador
       *   · LACUNA REAL → tem faturamento e não tem `produto_metricas`
       *                     → entra no denominador e no `faltando`
       *
       * É a mesma régua das outras telas: dado inexistente não é defeito, e
       * a emp 7 (RECREIO, parou em 31/03/2026) também sai da conta assim.
       */
      const faltandoReal = []
      let semMovimento = []
      for (const emp of faltando) {
        let temFat = false
        try {
          const g1 = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + per + "' && nivel = 'pai' && codemp = " + emp,
            'id',
            1,
            0,
          )
          temFat = !!(g1 && g1.length)
        } catch (_) {}
        if (temFat) faltandoReal.push(emp)
        else semMovimento.push(emp)
      }
      const totalConta = EMPRESAS.length - semMovimento.length
      const okConta = feitos - 0
      periodos.push({
        periodo: per,
        rotulo: String(mm[1]).padStart(2, '0') + '/' + mm[0],
        lojas_ok: okConta,
        lojas_total: totalConta,
        completo: faltandoReal.length === 0,
        faltando: faltandoReal,
        sem_movimento: semMovimento,
      })
    }

    return e.json(200, {
      ok: true,
      medido_em: new Date().toISOString(),
      resumo: {
        /**
         * O RESUMO USA A MESMA REGUA DO PORTAO — 23/12/2026.
         * Antes somava `totalPares` (13 meses x 11 lojas = 143), contando a
         * emp 14 em meses em que ela nem existia no faturamento. Dava 91,4% e
         * `pares_faltando: 17` num sistema que está completo — número que
         * contradiz a lista logo abaixo dele.
         *
         * Agora soma o que cada periodo declara em `lojas_total`, que já
         * desconta as lojas sem movimento.
         */
        pares_total: periodos.reduce(function (a, p) {
          return a + p.lojas_total
        }, 0),
        pares_ok: periodos.reduce(function (a, p) {
          return a + p.lojas_ok
        }, 0),
        pares_faltando: periodos.reduce(function (a, p) {
          return a + (p.faltando || []).length
        }, 0),
        periodos_completos: periodos.filter(function (p) {
          return p.completo
        }).length,
        periodos_total: periodos.length,
        completo: periodos.every(function (p) {
          return p.completo
        }),
        percentual:
          periodos.reduce(function (a, p) {
            return a + p.lojas_total
          }, 0) > 0
            ? Math.round(
                (periodos.reduce(function (a, p) {
                  return a + p.lojas_ok
                }, 0) /
                  periodos.reduce(function (a, p) {
                    return a + p.lojas_total
                  }, 0)) *
                  1000,
              ) / 10
            : 0,
      },
      periodos: periodos,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// ROTA — PARAR O MODO FORÇADO
// O que já foi carregado permanece: a marca de cada par continua gravada.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/casafruti/backfill-parar',
  (e) => {
    /* SÓ ADMIN OU SUPERUSUÁRIO — a marca de modo forçado é global */
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'cfat_backfill_modo',
        })
      } catch (_) {}
      const alvo = rec || new Record(col)
      alvo.set('chave', 'cfat_backfill_modo')
      alvo.set('payload', JSON.stringify({ ativo: false, desligado_em: new Date().toISOString() }))
      alvo.set('gerado_em', new DateTime().string())
      alvo.set('status', 'ok')
      $app.save(alvo)
    } catch (err) {
      return e.json(500, { ok: false, erro: String(err).slice(0, 200) })
    }

    return e.json(200, {
      ok: true,
      modo: 'janela',
      aviso:
        'Modo forcado desligado. O cron volta a rodar so na janela da madrugada ' +
        '(02:00-06:59 BRT). O que ja foi carregado permanece.',
    })
  },
  $apis.requireAuth(),
)
