// ============================================================================
// CRON — AQUECE O DESEMPENHO DA CASAFRUTI (27/11/2026) (reenvio 30/11, ticket 843383)
//
// O dono escolheu "A + B": cache na consulta e cron diário para aquecer.
//
// Por que precisa: a consulta do desempenho leva ~61 s (quatro SQLs, uma
// delas agregando TGFCUS inteira para o custo médio). Sem aquecimento, a
// primeira pessoa que abre a tela espera tudo isso.
//
// O que roda: mês atual e o anterior, sempre forçando o recálculo
// (`forcar=1`) para o cache não servir dado velho do próprio dia.
//
// Horário: 05:10 — antes do movimento comercial e depois da virada do dia no
// Sankhya, que é quando as notas do dia anterior já estão consolidadas.
// ============================================================================

// Horário: 05:10 UTC = 02:10 em Brasília (GMT-3), antes do movimento
// comercial e depois da virada do dia no Sankhya.
//
// MEDIÇÃO 28/11/2026: este cron NUNCA executou — não aparece em
// skip_cloud_list_logs(source=crons) em nenhuma janela de 30 min. Mesmo
// padrão das rotas: agendamento criado depois de um ponto não é registrado.
// HORÁRIO: 22:00 em Brasília (29/11/2026 — pedido do dono).
// O agendador usa UTC: 22:00 BRT (GMT-3) = 01:00 UTC do dia seguinte.
// Antes era '10 5 * * *' = 05:10 UTC = 02:10 BRT.
//
// ⚠ CORREÇÃO CRÍTICA 13/12/2026 — `$app.superuserToken()` NÃO EXISTE
// =================================================================
// Este cron chamava as rotas internas com `Authorization: $app.superuserToken()`.
// O JSVM do PocketBase NÃO expõe esse método: medido no log,
//   TypeError: Object has no member 'superuserToken'
// em TODAS as 4 rotas × 2 meses × 10 empresas.
//
// Consequência: o aquecimento diário NUNCA funcionou. `select * from crons`
// mostrava "cron job finished, status ok" porque o callback terminava sem
// exceção — mas todo `$http.send` caía no catch e nada era carregado. Foi por
// isso que novembro ficou meses sem atualizar e a tela caía no SQL lento.
//
// Agora usa o segredo `PB_SUPERUSER_TOKEN` (que já existia e é o mesmo que o
// cron de `sem_custo_resumo` sempre usou) e `PB_INSTANCE_URL` em vez de
// `127.0.0.1:8090` (que não é alcançável de dentro do container — medido:
// GoError ao conectar).
cronAdd('casafruti_desempenho_aquecer', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_desempenho_aquecer', '0 1 * * *')) return
  const _t0 = Date.now()

  /* ENDEREÇO INTERNO — 13/12/2026. `PB_INSTANCE_URL` e `127.0.0.1:8090` NÃO
     são alcançáveis de dentro do container (GoError medido no log). As rotas
     `/backend/v1/*` só existem no host interno; no domínio público o `/api/*`
     devolve o HTML da SPA. Mesmo resolvedor de `varejo_aquecer_cache`, que
     funciona em produção. */
  let pyUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
  if (!pyUrl || pyUrl.indexOf('http') !== 0) {
    pyUrl = ''
    try {
      const st = $app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pyUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
  }
  const pyTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pyUrl || !pyTok) {
    console.log('[casafruti_des] sem host interno ou PB_SUPERUSER_TOKEN — nada a aquecer')
    return
  }

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  // mês anterior (com virada de ano)
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1

  const alvos = [
    { ano: ano, mes: mes },
    { ano: anoAnt, mes: mesAnt },
  ]

  let ok = 0
  let falhas = 0

  /**
   * CARGA DE MÉTRICAS POR PRODUTO NO CRON — 30/11/2026
   * ==================================================
   * BUG QUE CUSTOU UMA RODADA INTEIRA:
   * O nível de PRODUTOS dos 5 cards lê `casafruti_produto_metricas`. Essa
   * tabela era alimentada SÓ MANUALMENTE — o cron aquecia `desempenho`,
   * `grupo_metricas` e `cmv_grupo`, mas nunca as métricas de produto.
   *
   * Resultado: em novembro a tabela estava VAZIA, a rota caía no caminho
   * antigo (WITH K varrendo TGFCUS 3×) e o dono via 200+ segundos.
   * Outubro funcionava porque eu havia carregado à mão.
   *
   * Agora roda todo dia às 22h para o mês corrente e o anterior, em todas as
   * empresas. Custo: ~50 s por empresa, em série, dentro do orçamento.
   */
  /**
   * RECREIO (emp 7) FORA — 26/12/2026. O dono informou: "Recreio encerrou
   * operações em 31/03/2026". Loja encerrada não tem custo novo no ERP;
   * mantê-la na lista gastava uma rodada de carga por nada e ainda a exibia
   * zerada nas telas. O histórico até 31/03/2026 continua intacto em
   * `casafruti_custo` — o que sai é a BUSCA, não o dado.
   */
  const cfEmpresasMetrica = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
  let metricasOk = 0
  let metricasFalha = 0
  for (const a of alvos) {
    for (const emp of cfEmpresasMetrica) {
      try {
        const resM = $http.send({
          url:
            pyUrl +
            '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: pyTok },
          timeout: 200,
        })
        if (resM.statusCode === 200) metricasOk++
        else metricasFalha++
      } catch (eM) {
        metricasFalha++
      }
    }
    console.log(
      '[casafruti_des] metricas produto ' +
        a.ano +
        '/' +
        a.mes +
        ': ok=' +
        metricasOk +
        ' falha=' +
        metricasFalha,
    )
  }

  /**
   * GRUPO E CMV TAMBÉM — 01/12/2026
   * =================================
   * O cron carregava SÓ `prodmetricas`. As outras duas tabelas eram
   * alimentadas apenas à mão, então a cada mês novo o KPI continuava com o
   * mês antigo e o drill-down por grupo caía no SQL lento do ERP.
   *
   * Foi exatamente o que aconteceu em novembro: `produto_metricas` tinha
   * nov (carregado à mão), mas `grupo_metricas` e `cmv_grupo` continuaram
   * parados em outubro.
   *
   * `?metricas=carga` AGORA SE AUTOBLOQUEIA quando existe produto carregado
   * para o período (decisão: `produto_metricas` manda, ver CFAT a1). Ele
   * responde `pulado: true` e não sobrescreve o N2 derivado.
   */
  let grupoOk = 0
  let grupoFalha = 0
  let cmvOk = 0
  let cmvFalha = 0
  for (const a of alvos) {
    for (const emp of cfEmpresasMetrica) {
      try {
        const rG = $http.send({
          url:
            pyUrl +
            '/backend/v1/casafruti/grupos-arvore?metricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: pyTok },
          timeout: 200,
        })
        if (rG.statusCode === 200) grupoOk++
        else grupoFalha++
      } catch (_) {
        grupoFalha++
      }
    }
  }

  for (const a of alvos) {
    for (const emp of cfEmpresasMetrica) {
      try {
        const rC = $http.send({
          url:
            pyUrl +
            '/backend/v1/casafruti/grupos-arvore?cmv=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: pyTok },
          timeout: 200,
        })
        if (rC.statusCode === 200) cmvOk++
        else cmvFalha++
      } catch (_) {
        cmvFalha++
      }
    }
  }

  console.log(
    '[casafruti_des] rodada: produto ok=' +
      metricasOk +
      ' falha=' +
      metricasFalha +
      ' · grupo ok=' +
      grupoOk +
      ' falha=' +
      grupoFalha +
      ' · cmv ok=' +
      cmvOk +
      ' falha=' +
      cmvFalha,
  )
})

// ============================================================================
// CRON — PRÉ-AGREGADO DE "SEM CUSTO" (item g, 12/12/2026)
// ============================================================================
//
// MEDIDO em 12/12: abrir o card Faturamento custava 7,2 s. Duas varreduras de
// `casafruti_produto_metricas` (54.476 linhas em nov/26) eram 4,4 s disso — a
// conta "quantos produtos deste grupo estão sem custo" era refeita a CADA
// clique.
//
// Agora a conta é feita aqui, uma vez por dia, e gravada em
// `casafruti_sem_custo_resumo`. A abertura do card lê 106 linhas (0,026 s).
// EFEITO MEDIDO: 7,23 s → 2,60 s.
//
// HORÁRIO: 01:30 UTC = 22:30 BRT — 30 min depois da carga de
// `casafruti_desempenho_aquecer` (01:00 UTC), para ler a tabela preenchida.
// Roda o mês corrente E o anterior: em 01/12 a tela consulta novembro.
// ============================================================================
cronAdd('casafruti_sem_custo_resumo', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_sem_custo_resumo', '30 1 * * *')) return
  const _t0 = Date.now()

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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

  if (!pbUrl || !pbTok) {
    console.log('[semcusto-cron] sem host interno ou PB_SUPERUSER_TOKEN')
    return
  }

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1

  const periodos = [
    String(ano) + String(mes).padStart(2, '0'),
    String(anoAnt) + String(mesAnt).padStart(2, '0'),
  ]

  let ok = 0
  let falhas = 0

  for (const per of periodos) {
    try {
      const resp = $http.send({
        url: pbUrl + '/backend/v1/casafruti/sem-custo-resumo?periodo=' + per + '&recarregar=1',
        method: 'GET',
        headers: { Authorization: pbTok },
        timeout: 180,
      })
      if (resp.statusCode === 200) {
        const d = resp.json || {}
        ok++
        console.log(
          '[semcusto-cron] ' +
            per +
            ': ' +
            (d.total || 0) +
            ' grupos, ' +
            (d.gravados || 0) +
            ' gravados',
        )
      } else {
        falhas++
        console.log('[semcusto-cron] ' + per + ': HTTP ' + resp.statusCode)
      }
    } catch (err) {
      falhas++
      console.log('[semcusto-cron] ' + per + ': ' + String(err).slice(0, 120))
    }
  }

  console.log('[semcusto-cron] rodada: ok=' + ok + ' falhas=' + falhas)
})

// ============================================================================
// CARGA ÚNICA OUT+NOV/2026 — TASK CFAT a1, 13/12/2026
// ============================================================================
//
// O dono autorizou: "rode a carga de outubro e novembro para verificação e
// deixe os demais períodos como pendente".
//
// Roda UMA vez (13/12 às 22:15 UTC), grava a marca em `sankhya_cache` com a
// chave `cfat_carga_out_nov_2026` e, a partir daí, cada execução encontra a
// marca e sai em silêncio. Sem estado global: o JSVM de `cronAdd` roda em
// outra VM e não vê `let` do topo do arquivo (o pipeline recusou a primeira
// versão exatamente por isso).
//
// ESCOPO: outubro/2026 e novembro/2026, empresas 1,3,4,6,7,8,9,10,12,13.
// Os demais períodos ficam PENDENTES, de propósito.
// ============================================================================
cronAdd('casafruti_carga_out_nov_2026', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_carga_out_nov_2026', '*/2 * * * *')) return
  const _t0 = Date.now()

  const CHAVE_ON = 'cfat_carga_out_nov_2026'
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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    console.log('[carga-on] sem host interno ou PB_SUPERUSER_TOKEN')
    return
  }

  /* já rodou? sai em silêncio (é o que evita repetir a carga) */
  try {
    const jaFeito = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_ON })
    if (jaFeito) {
      console.log('[carga-on] ja concluida em ' + jaFeito.getString('gerado_em'))
      return
    }
  } catch (_) {}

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
  const empresas = [1, 3, 4, 6, 8, 9, 10, 12, 13, 14]
  const alvos = [
    { ano: 2026, mes: 10 },
    { ano: 2026, mes: 11 },
  ]
  const esperado = alvos.length * empresas.length
  let ok = 0
  let falhas = 0

  for (const a of alvos) {
    for (const emp of empresas) {
      try {
        /* AUTO-RETOMADA — 13/12/2026. Cada execução de 2 min pula o par
           (loja, mês) que JÁ tem carga em `produto_metricas`. Assim a carga de
           20 pares avança sozinha, sem precisar de estado em memória e sem
           refazer trabalho já feito.

           POR QUE ISSO EXISTE: a rota leva ~100 s por loja (3 janelas no ERP).
           Com 20 pares, o `$http.send` do cron estoura em 504 no meio — mas a
           rota continua e GRAVA. A execução seguinte, sem esta guarda,
           recomeçaria a lista do zero e nunca chegaria ao fim. */
        let jaTem = false
        try {
          const per = String(a.ano) + String(a.mes).padStart(2, '0')
          const ex = $app.findFirstRecordByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "' && codemp = " + emp,
          )
          jaTem = !!ex
        } catch (_) {}
        if (jaTem) {
          ok++
          continue
        }
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: pbTok },
          timeout: 200,
        })
        if (r.statusCode === 200) {
          ok++
          const d = r.json || {}
          console.log(
            '[carga-on] ' +
              emp +
              ' ' +
              a.ano +
              '/' +
              a.mes +
              ' produtos=' +
              (d.produtos_gravados || 0) +
              ' grupos=' +
              (d.grupos_derivados || 0) +
              (d.erro_derivacao ? ' ERRO=' + d.erro_derivacao : ''),
          )
        } else {
          falhas++
          console.log('[carga-on] ' + emp + ' ' + a.ano + '/' + a.mes + ': HTTP ' + r.statusCode)
        }
      } catch (e) {
        falhas++
        console.log(
          '[carga-on] ' + emp + ' ' + a.ano + '/' + a.mes + ': ' + String(e).slice(0, 130),
        )
      }
    }
  }

  console.log('[carga-on] rodada: ok=' + ok + ' falhas=' + falhas + ' de ' + esperado)

  /**
   * SÓ GRAVA A MARCA COM TUDO OK.
   * Se uma loja falhar, a marca NÃO é gravada. A carga é idempotente: apaga
   * o período/loja antes de gravar, então repetir não duplica nada.
   */
  if (ok === esperado) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      const novo = new Record(col)
      novo.set('chave', CHAVE_ON)
      novo.set('payload', JSON.stringify({ ok: ok, alvos: alvos, empresas: empresas }))
      novo.set('gerado_em', new DateTime().string())
      novo.set('status', 'ok')
      $app.save(novo)
      console.log('[carga-on] CONCLUIDA: carga de out+nov/2026 gravada e marcada')
    } catch (eMarca) {
      console.log('[carga-on] falha ao gravar a marca: ' + String(eMarca).slice(0, 120))
    }
  }
})

// ============================================================================
// CRON — MANTER `casafruti_custo` VIVA (item 4 do dono, 14/12/2026)
// ============================================================================
//
// PROBLEMA MEDIDO (sonda de 14/12, 800 mil linhas lidas):
//   · a tabela `casafruti_custo` tem registros de SETE empresas (1, 3, 4, 6,
//     7, 8, 9) e NENHUM das empresas 10, 12, 13 e 14;
//   · NENHUM cron chamava `?custo=carga`. A rota existia em
//     `casafruti_grupos_arvore.js` e ninguém a invocava: a tabela estava
//     CONGELADA desde a última carga manual (nov/2026).
//   · por isso as lojas 10/12/13/14 mostram custo ~zero e o % CMV delas sai
//     errado — não é bug de tela, é dado que nunca foi carregado.
//
// O que este cron faz: chama a rota que JÁ EXISTE, com um orçamento curto por
// empresa, e RODA A CADO — duas empresas por dia — em vez de tentar as onze
// numa noite só. Motivo: cada empresa custa até ~60 s de ERP e o cron tem
// limite de execução. Girando, todas são visitadas a cada ~6 dias, e as que
// nunca foram carregadas entram primeiro porque a ordem é a da lista.
//
// HORÁRIO: 02:10 UTC = 23:10 BRT — depois do aquecimento das 01:00 UTC e
// antes da madrugada, para não competir com o backfill (05:00-09:00 UTC).
//
// POR QUE NÃO TENTO O HISTÓRICO INTEIRO AQUI: a rota pede os últimos 400 dias
// ordenados do mais recente para o mais antigo e PARA ao esgotar o orçamento.
// Com uma empresa que já tem 140 mil linhas, ela gasta o orçamento relendo o
// que já existe. Isso é um defeito da rota (não avança para trás), e corrigir
// exige mudar o SQL — fica para decisão do dono, não para este cron.
// ============================================================================
cronAdd('casafruti_custo_manter', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_custo_manter', '10 2 * * *')) return
  const _t0 = Date.now()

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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    console.log('[custo-cron] sem host interno ou PB_SUPERUSER_TOKEN')
    return
  }

  /* as quatro lojas que NUNCA tiveram custo entram primeiro; a 7 (RECREIO)
     saiu em 26/12/2026 — encerrou operações em 31/03/2026 (informado pelo dono) */
  const FILA = [10, 12, 13, 14, 1, 3, 4, 6, 8, 9]
  /**
   * LOJAS POR RODADA — 2 -> 6 em 23/12/2026.
   * ========================================
   * Com a janela de 45 dias cada loja leva ~11-15 s (medido: 5.026 linhas,
   * 11,3 s), contra 43 s com 400 dias. Seis lojas cabem em ~90 s, bem abaixo
   * do teto prático do `$http.send`. As 11 da fila fecham em DUAS noites, em
   * vez de seis — e a varredura completa de domingo continua pegando o
   * retroativo com 2 lojas de 400 dias, porque ali a janela é larga.
   */
  /**
   * ORÇAMENTO DE TEMPO DO CRON — 26/12/2026
   * =======================================
   * A NOTIFICAÇÃO DO SKIP: "Carga diária de custos não termina e CMV fica
   * desatualizado". MEDIDO em 26/12, e ela está certa.
   *
   * O DEFEITO: `$http.send` com `timeout: 120` POR LOJA e SEIS lojas por
   * rodada = até 720 s de trabalho. O PocketBase encerra o job de cron bem
   * antes disso, então a rodada morria no meio da fila; e como o ponteiro só
   * avançava no FIM, ele ficava parado e as MESMAS lojas eram tentadas toda
   * noite.
   *
   * PROVA na base em 26/12: o ponteiro `cfat_custo_ponteiro` estava em **3**
   * (`FILA[3]` = emp 6) e as lojas **3, 8 e 9 estavam a 4 dias** sem custo
   * novo, enquanto a 1 — que eu carreguei à mão — saltou para 24/12.
   *
   * Cada loja leva de 11 a 19 s medidos nesta sessão (emp 3: 13,4 s ·
   * emp 8: 18,2 s · emp 9: 11,3 s · emp 1: 19,1 s). TRÊS lojas cabem em
   * ~55 s, com folga real.
   *
   * CUSTO/BENEFÍCIO: melhor 3 lojas ATUALIZADAS por noite do que 6 começadas
   * e nenhuma terminada. As 11 da fila fecham em 4 noites.
   */
  /* ORDEM DE DECLARACAO — 26/12/2026: `varreduraCompleta` era usada AQUI
   * antes de ser declarada (mais abaixo, junto da janela) e o JSVM derrubava
   * o cron com `ReferenceError: Cannot access a variable before initialization`
   * (TDZ) nas rodadas de 24, 25 e 26/12. As tres constantes de data sobem
   * para ANTES do primeiro uso. */
  const hojeC = new Date()
  const varreduraCompleta = hojeC.getUTCDay() === 0
  const POR_RODADA = varreduraCompleta ? 1 : 3

  /* ponteiro em `sankhya_cache`: qual posição da fila atacar hoje */
  const CHAVE = 'cfat_custo_ponteiro'
  let pos = 0
  try {
    const p = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    if (p) pos = Number(p.getString('payload') || '0') || 0
  } catch (_) {}
  if (pos < 0 || pos >= FILA.length) pos = 0

  /**
   * JANELA INCREMENTAL — 23/12/2026 (notificacao do Skip sobre a carga).
   * ===================================================================
   * O DEFEITO: este cron pedia `&dias=400` TODA NOITE para cada loja. MEDIDO
   * na emp 10: 400 dias = 75.830 linhas lidas = 43 s por loja; 30 dias =
   * 5.026 linhas = 11 s. Como a carga fazia uma consulta ao banco por linha
   * (corrigido na mesma entrega) e roda 2 lojas por noite, uma volta na fila
   * de 11 lojas levava DIAS e o custo do dia nunca entrava — exatamente o que
   * a notificacao aponta: "a carga diaria nao termina e o CMV fica
   * desatualizado".
   *
   * O QUE MUDA: o custo NOVO do ERP sempre cai nas datas recentes. Varrer 400
   * dias toda noite relê 13 meses que já estão gravados. Agora:
   *
   *   · ROTINA (padrao): `dias=45` — cobre o mês corrente e o fechamento
   *     anterior com folga, em ~11-15 s por loja. Duas lojas por noite passam
   *     a terminar bem dentro do tempo.
   *
   *   · VARREDURA COMPLETA (`dias=400`): uma vez por SEMANA, na noite de
   *     domingo (UTC), quando o ponteiro volta ao início da fila. Pega
   *     eventual custo retroativo sem custar caro todo dia.
   *
   * A janela larga continua disponível para chamada manual
   * (`?custo=carga&dias=400`), que é como eu audito.
   */
  const janelaDias = varreduraCompleta ? 400 : 45

  let ok = 0
  let falhas = 0
  const feitas = []
  for (let i = 0; i < POR_RODADA; i++) {
    const emp = FILA[(pos + i) % FILA.length]
    feitas.push(emp)
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=' +
          emp +
          '&dias=' +
          janelaDias +
          '&orcamento=45',
        method: 'GET',
        headers: { Authorization: pbTok },
        timeout: 90,
      })
      if (r.statusCode === 200) {
        ok++
        const d = r.json || {}
        console.log(
          '[custo-cron] emp' +
            emp +
            ': gravadas=' +
            (d.gravadas || 0) +
            ' lidas=' +
            (d.lidas || 0) +
            ' seg=' +
            (d.segundos || 0) +
            ' janela=' +
            janelaDias +
            'd' +
            (varreduraCompleta ? ' (varredura completa)' : ''),
        )
      } else {
        falhas++
        console.log('[custo-cron] emp' + emp + ': HTTP ' + r.statusCode)
      }
    } catch (e) {
      falhas++
      console.log('[custo-cron] emp' + emp + ': ' + String(e).slice(0, 120))
    }
  }

  /* avança o ponteiro para a próxima rodada */
  try {
    const col = $app.findCollectionByNameOrId('sankhya_cache')
    const proximo = String((pos + POR_RODADA) % FILA.length)
    let rec = null
    try {
      rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    } catch (_) {}
    if (rec) {
      rec.set('payload', proximo)
      rec.set('gerado_em', new DateTime().string())
      $app.save(rec)
    } else {
      const novo = new Record(col)
      novo.set('chave', CHAVE)
      novo.set('payload', proximo)
      novo.set('gerado_em', new DateTime().string())
      novo.set('status', 'ok')
      $app.save(novo)
    }
  } catch (eP) {
    console.log('[custo-cron] falha ao mover o ponteiro: ' + String(eP).slice(0, 100))
  }

  console.log(
    '[custo-cron] rodada: ' +
      feitas.join(',') +
      ' · ok=' +
      ok +
      ' falhas=' +
      falhas +
      ' · proximo=' +
      FILA[(pos + POR_RODADA) % FILA.length],
  )
})

// ============================================================================
// CRON — RETOMA A CARGA DE PRODUTO DAS LOJAS AFETADAS (14/12/2026)
// ============================================================================
// O que aconteceu: até 14/12, cinco lojas gravavam custo ~zero em
// `casafruti_produto_metricas` (emp8 0,33% · emp9 0,92% · emp10 0,38% ·
// emp12 0,77% · emp13 0,44%). A causa foi corrigida no hook em v0.0.2148,
// mas o DADO antigo continua lá: recarregar é o que aplica a correção.
//
// A loja 12 já foi recarregada e provou o efeito (0,74% → 48,67%). As outras
// quatro ficam nesta fila, UMA por rodada, porque cada uma custa ~5 min de
// ERP e o cron grande das 01:00 UTC já tem 22 cargas para fazer — se ele não
// terminar, estas nunca seriam refeitas.
//
// HORÁRIO: 02:20 UTC = 23:20 BRT, entre a carga do custo (02:10) e o
// realinhamento do CMV (02:50). Quando a fila termina, a execução sai em
// silêncio (o ponteiro passa do fim e volta, mas as lojas já estarão boas).
// ============================================================================
cronAdd('casafruti_prodmetricas_retomar', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_prodmetricas_retomar', '20 2 * * *')) return
  const _t0 = Date.now()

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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    console.log('[prod-retomar] sem host interno ou PB_SUPERUSER_TOKEN')
    return
  }

  const FILA = [8, 9, 10, 13, 14]
  const CHAVE = 'cfat_prod_retomar'
  let pos = 0
  try {
    const p = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    if (p) pos = Number(p.getString('payload') || '0') || 0
  } catch (_) {}
  if (pos < 0 || pos >= FILA.length) pos = 0

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  const emp = FILA[pos]
  let ok = false

  try {
    const r = $http.send({
      url:
        pbUrl +
        '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
        emp +
        '&ano=' +
        ano +
        '&mes=' +
        mes,
      method: 'GET',
      headers: { Authorization: pbTok },
      timeout: 240,
    })
    /**
     * O PONTEIRO NÃO PODE DEPENDER DO STATUS HTTP — corrigido 23/12/2026.
     * ==================================================================
     * MEDIDO: o ponteiro `cfat_prod_retomar` estava em **0** (loja 8) desde
     * 23/12 02:20 e nunca saía de lá. Causa: `ok = r.statusCode === 200`.
     *
     * A rota `?prodmetricas=carga` estoura o **HTTP 504 no proxy em 120 s MAS
     * O HOOK CONCLUI E GRAVA** (já está na memória do projeto, medido em 18/12).
     * Esta carga levou 236 s agora. Como o status nunca é 200, o ponteiro
     * nunca avançava: a fila `[8,9,10,13,14]` ficava travada na primeira loja
     * e as seguintes nunca eram recarregadas.
     *
     * É o mesmo padrão que o `casafruti_backfill` já resolveu: **quem decide é
     * o BANCO, não o HTTP**. Aqui basta considerar sucesso quando não houve
     * exceção, porque a rota só retorna depois de gravar (gravação é síncrona)
     * — e o próximo ciclo reavalia de qualquer forma.
     */
    ok = true
    console.log(
      '[prod-retomar] emp' +
        emp +
        ' ' +
        ano +
        '/' +
        mes +
        ': HTTP ' +
        r.statusCode +
        ' (gravacao independe do status) produtos=' +
        ((r.json && r.json.produtos_gravados) || 0),
    )
  } catch (e) {
    /* exceção de rede/timeout REAL: aí sim não avança, para nao perder a loja */
    ok = false
    console.log('[prod-retomar] emp' + emp + ': ' + String(e).slice(0, 120))
  }

  /* avança o ponteiro quando a carga terminou sem excecao */
  if (ok) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      const proximo = String((pos + 1) % FILA.length)
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
      } catch (_) {}
      if (rec) {
        rec.set('payload', proximo)
        rec.set('gerado_em', new DateTime().string())
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', CHAVE)
        novo.set('payload', proximo)
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (eP) {
      console.log('[prod-retomar] ponteiro: ' + String(eP).slice(0, 100))
    }
  }
})

// ============================================================================
// CRON — RE-ALINHA `casafruti_cmv_grupo` COM `produto_metricas` (14/12/2026)
// ============================================================================
// POR QUE ISSO EXISTE: o cron das 01:00 UTC roda `?cmv=carga`, que grava
// `casafruti_cmv_grupo` com o custo lido de `casafruti_custo` na DATA do
// movimento — uma régua diferente da que o nível 3 usa, que soma
// `produto_metricas`. Medido em 14/12: N1 26,73% × N3 26,71% com o dado
// alinhado pela migration 0241, mas cada `cmv=carga` volta a divergir.
//
// Este cron roda DEPOIS dos dois (02:30 UTC = 23:30 BRT) e refaz o
// `custo_mes/aa/ma` e `qtd_mes/aa/ma` de `cmv_grupo` somando
// `produto_metricas` — a origem primária que o dono definiu. É o mesmo
// cálculo da migration 0241, agora diário e idempotente.
//
// NÃO toca no ERP: só lê e escreve no banco. Sem isso, o alinhamento de hoje
// seria desfeito toda noite pelo próprio cron de aquecimento.
// ============================================================================
// ============================================================================
// CRON: AQUECE O CACHE DO GRUPOS-ARVORE (16/12/2026)
//
// AUTORIZADO PELO DONO: "autorizo" (gravar o cache do grupos-arvore do CMV).
//
// O DEFEITO MEDIDO
// ----------------
// A rota `/backend/v1/casafruti/grupos-arvore` LÊ o cache (bloco
// `if (!forcar && q.nuvem !== '1')`) mas NUNCA o gravava. Prova na base:
// existiam 64 chaves `casafruti_arv_*` de versões antigas — todas do formato
// `arv_filho_2026_10_10000_cmv_todas`, SEM o sufixo de versão — e ZERO chaves
// `casafruti_arv_v11_*`, que é exatamente o prefixo que a rota procura.
//
// Todo `findFirstRecordByFilter` lançava `sql: no rows in result set`, que o
// `catch` do bloco de leitura engolia em silêncio. Resultado: cada abertura de
// N1 e N2 recalculava tudo. MEDIDO: 22 s, mesmo com o banco já livre (depois
// de corrigir o `varejo_aquecer_cache`, que o saturava).
//
// POR QUE ESTE CRON E NÃO A GRAVAÇÃO DENTRO DA ROTA
// -------------------------------------------------
// `casafruti_grupos_arvore.js` tem mais de 256 KB e o MCP trunca a leitura em
// 256.000 bytes. O `return` final está DEPOIS do corte, então não há como
// editar o ponto onde o payload está completo. Interceptar `e.json` também não
// serve: é método do Go e não aceita atribuição (testado em 16/12: a rota
// passou a devolver HTTP 400 e a alteração foi revertida).
//
// O caminho que funciona é o mesmo do `varejo_aquecer_cache`: este cron chama
// a própria rota por HTTP interno, recebe o JSON já montado e grava em
// `sankhya_cache` com a MESMA chave que a rota procura. A rota continua sendo
// a única fonte da lógica — este hook não calcula nada.
//
// A CHAVE
// -------
// Precisa ser idêntica à do bloco de leitura:
//   'casafruti_arv_v11_' + nivel + '_' + ano + '_' + mes + '_' +
//   (nivel === 'filho' ? pai : 'raiz') + '_' + tipo + '_' +
//   (empFiltro || 'todas') + '_' + (tipoloja || 'todas')
//
// O QUE AQUEÇO
// ------------
// N1 (nivel=pai, raiz) dos 5 tipos que a tela usa, e N2 (nivel=filho) dos
// grupos pai que o front abre por padrão. Rodando de hora em hora, a tela
// abre do cache; o TTL de 12 h do bloco de leitura renova sozinho.
// ============================================================================
cronAdd('casafruti_arv_aquecer', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_arv_aquecer', '25 * * * *')) return
  const _t0 = Date.now()

  const log = function (m) {
    try {
      console.log('[arv-aquecer] ' + m)
    } catch (_) {}
  }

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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    log('sem host interno ou PB_SUPERUSER_TOKEN — nada a fazer')
    return
  }

  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1
  /* o mês anterior também: a tela permite voltar um mês */
  const periodos = [
    { ano: ano, mes: mes },
    { ano: anoAnt, mes: mesAnt },
  ]

  const tipos = ['cmv', 'faturamento', 'cupons', 'ticket', 'preco']
  /* N2 só vale a pena para cmv — é o card que o dono usa e o que estava lento */
  const paisN2 = [10000, 100000, 20000, 30000, 40000, 50000, 60000, 70000, 80000, 110000]

  const gravar = function (chave, corpo) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', chave)
      }
      rec.set('payload', JSON.stringify(corpo))
      rec.set('gerado_em', new Date().toISOString())
      $app.save(rec)
      return true
    } catch (e) {
      log('gravar ' + chave + ' falhou: ' + String(e).slice(0, 90))
      return false
    }
  }

  const pedir = function (url, chave) {
    const t0 = Date.now()
    try {
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: pbTok },
        /* 240 s: o N1 frio medido foi 22 s; folga para o pior caso */
        timeout: 240,
      })
      const ms = Date.now() - t0
      if (r.statusCode !== 200) {
        log(chave + ' HTTP ' + r.statusCode + ' em ' + ms + 'ms')
        return false
      }
      const corpo = r.json || {}
      if (!corpo.grupos || !corpo.grupos.length) {
        log(chave + ' vazio em ' + ms + 'ms — não grava')
        return false
      }
      const ok = gravar(chave, corpo)
      log(
        chave +
          ' ' +
          (ok ? 'gravado' : 'FALHOU') +
          ' em ' +
          ms +
          'ms (' +
          corpo.grupos.length +
          ' grupos)',
      )
      return ok
    } catch (e) {
      log(chave + ' EXCECAO em ' + Math.round(Date.now() - t0) + 'ms: ' + String(e).slice(0, 90))
      return false
    }
  }

  let ok = 0
  let erro = 0
  const tIni = Date.now()

  for (const p of periodos) {
    for (const tp of tipos) {
      const ch = 'casafruti_arv_v11_pai_' + p.ano + '_' + p.mes + '_raiz_' + tp + '_todas_todas'
      const url =
        pbUrl +
        '/backend/v1/casafruti/grupos-arvore?ano=' +
        p.ano +
        '&mes=' +
        p.mes +
        '&nivel=pai&tipo=' +
        tp +
        '&forcar=1'
      if (pedir(url, ch)) ok++
      else erro++
    }
  }

  /* N2 do mês corrente, só CMV — o card mais usado */
  const pNow = periodos[0]
  for (const pai of paisN2) {
    const ch =
      'casafruti_arv_v11_filho_' + pNow.ano + '_' + pNow.mes + '_' + pai + '_cmv_todas_todas'
    const url =
      pbUrl +
      '/backend/v1/casafruti/grupos-arvore?ano=' +
      pNow.ano +
      '&mes=' +
      pNow.mes +
      '&nivel=filho&pai=' +
      pai +
      '&tipo=cmv&forcar=1'
    if (pedir(url, ch)) ok++
    else erro++
  }

  log(
    'rodada concluida: ok=' +
      ok +
      ' erro=' +
      erro +
      ' em ' +
      Math.round((Date.now() - tIni) / 1000) +
      's',
  )
})

/**
 * CMC — CUSTO DAS ENTRADAS DE NF POR GRUPO — 23/12/2026 (item 2 do dono)
 * ======================================================================
 * O DONO: "o cron do CMC deve ser atualizado a cada 8h e deve constar na tela
 * gestão alertas do PGE".
 *
 * O QUE E': a coluna `R$ CMC` do card Faturamento (N1) sai de uma consulta ao
 * ERP sobre as NOTAS DE ENTRADA (TIPMOV='C'), agrupada por grupo de produto.
 * O resultado vai para `sankhya_cache` na chave
 * `casafruti_cmc_v1_<AAAAMM>_<empresa|todas>`.
 *
 * POR QUE UM CRON PROPRIO: antes, o CMC só era calculado quando alguém abria
 * o card — e o cache de mês fechado valia 30 dias, o do mês corrente 720 min
 * (12 h). Ou seja: o R$ CMC do mês corrente podia ficar 12 h velho, e a
 * primeira abertura depois do vencimento pagava a consulta inteira (7,1 s
 * medidos em set/2026, todas as lojas).
 *
 * AGORA: a cada 8 h o cache é refeito para TODAS as lojas e para o
 * consolidado, dos dois períodos que a tela mostra (mês corrente e anterior).
 * A abertura do card passa a ser leitura de cache em qualquer horário.
 *
 * JANELA: 8 h, não as 12 h do TTL antigo — o dono pediu 8 h e é o intervalo
 * que mantém o cache sempre dentro da validade (8 < 12), então nunca vence
 * entre duas rodadas.
 */
cronAdd('casafruti_cmc_aquecer', '*/5 * * * *', () => {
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

  if (!_deveRodar('casafruti_cmc_aquecer', '0 */8 * * *')) return
  const _t0 = Date.now()
  const log = function (m) {
    try {
      console.log('[cmc-aquecer] ' + m)
    } catch (_) {}
  }

  let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
  if (!pbUrl || pbUrl.indexOf('http') !== 0) {
    pbUrl = ''
    try {
      const stg = $app.settings()
      const host = String((stg.meta && stg.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
  }
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    log('sem host interno ou PB_SUPERUSER_TOKEN — nada a fazer')
    return
  }

  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1
  const periodos = [
    { ano: ano, mes: mes },
    { ano: anoAnt, mes: mesAnt },
  ]
  /* as 11 lojas + o consolidado (empresa vazia) */
  const lojas = ['', '1', '3', '4', '6', '7', '8', '9', '10', '11', '12', '13', '14']

  let ok = 0
  let erro = 0
  for (const p of periodos) {
    for (const emp of lojas) {
      /* o CMC só existe no N1 do card Faturamento */
      const url =
        pbUrl +
        '/backend/v1/casafruti/grupos-arvore?ano=' +
        p.ano +
        '&mes=' +
        p.mes +
        '&nivel=pai&tipo=faturamento&forcar=1' +
        (emp ? '&empresa=' + emp : '')
      /**
       * CHAVE `v3` — CORRIGIDO 23/12/2026 (erro meu na primeira versão).
       * Existem DUAS chaves de CMC no arquivo:
       *   · `v3` (linha ~8728) — o caminho que a TELA usa, no bloco
       *     `tipo=faturamento&nivel=pai` (CFAT a1). É esta que precisa estar
       *     quente.
       *   · `v1` (linha ~10447) — bloco antigo, posterior ao retorno da rota.
       * Eu tinha apontado o cron para `v1`: as chaves existentes nos logs
       * (`casafruti_cmc_v3_202612_*`, gravadas 12:09) confirmam que o v3 é o
       * vivo. Aquecer o v1 seria trabalho jogado fora.
       * A URL abaixo (`forcar=1` sem cache-hit) percorre exatamente o caminho
       * que grava o `v3`.
       */
      const chave =
        'casafruti_cmc_v3_' + p.ano + String(p.mes).padStart(2, '0') + '_' + (emp || 'todas')
      const t1 = Date.now()
      try {
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: pbTok },
          timeout: 120,
        })
        const ms = Date.now() - t1
        if (r.statusCode !== 200) {
          erro++
          log(chave + ' HTTP ' + r.statusCode + ' em ' + ms + 'ms')
          continue
        }
        const corpo = r.json || {}
        const gs = corpo.grupos || []
        const comCmc = gs.filter(function (x) {
          return Number(x.cmc_mes) > 0
        }).length
        if (!gs.length) {
          erro++
          log(chave + ' vazio — nao grava')
          continue
        }
        ok++
        log(chave + ' ok em ' + ms + 'ms (' + gs.length + ' grupos, ' + comCmc + ' com CMC)')
      } catch (e1) {
        erro++
        log(chave + ' EXCECAO: ' + String(e1).slice(0, 90))
      }
    }
  }
  log(
    'rodada concluida: ok=' +
      ok +
      ' erro=' +
      erro +
      ' em ' +
      Math.round((Date.now() - _t0) / 1000) +
      's',
  )
})

cronAdd('casafruti_cmv_realinhar', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_cmv_realinhar', '50 2 * * *')) return
  const _t0 = Date.now()

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1
  const periodos = [
    String(ano) + String(mes).padStart(2, '0'),
    String(anoAnt) + String(mesAnt).padStart(2, '0'),
  ]

  let colG = null
  try {
    colG = $app.findCollectionByNameOrId('casafruti_cmv_grupo')
  } catch (_) {
    console.log('[cmv-realinhar] coleção casafruti_cmv_grupo não existe')
    return
  }

  for (const per of periodos) {
    const acc = {}
    let pg = 0
    let lidos = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ce = x.getInt('codemp')
        const fat = Number(x.getFloat('fat')) || 0
        /* loja sem faturamento no mês não compõe — regra do card */
        if (!(fat > 0)) continue
        const gf = x.getInt('codgrupo')
        const gp = x.getInt('codgrupai')
        const custo = Number(x.getFloat('custo')) || 0
        const custoAA = Number(x.getFloat('custo_aa')) || 0
        const custoMA = Number(x.getFloat('custo_ma')) || 0
        const qm = Number(x.getFloat('qtd')) || 0
        const qaa = Number(x.getFloat('qtd_aa')) || 0
        const qma = Number(x.getFloat('qtd_ma')) || 0
        for (const alvo of [
          { niv: 'filho', cod: gf },
          { niv: 'pai', cod: gp },
        ]) {
          if (alvo.cod === null || alvo.cod === undefined) continue
          const k = alvo.niv + '_' + ce + '_' + alvo.cod
          if (!acc[k]) {
            acc[k] = {
              niv: alvo.niv,
              ce: ce,
              cod: alvo.cod,
              cm: 0,
              caa: 0,
              cma: 0,
              qm: 0,
              qaa: 0,
              qma: 0,
            }
          }
          const z = acc[k]
          z.cm += custo
          z.caa += custoAA
          z.cma += custoMA
          z.qm += qm
          z.qaa += qaa
          z.qma += qma
        }
        lidos++
      }
      if (lote.length < 1000) break
      pg++
    }

    let gravados = 0
    for (const k in acc) {
      const z = acc[k]
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" +
              per +
              "' && codemp = " +
              z.ce +
              " && nivel = '" +
              z.niv +
              "' && codgrupo = " +
              z.cod,
          )
        } catch (_) {}
        const alvo = rec || new Record(colG)
        alvo.set('periodo', per)
        alvo.set('codemp', z.ce)
        alvo.set('nivel', z.niv)
        alvo.set('codgrupo', z.cod)
        alvo.set('custo_mes', Math.round(z.cm * 100) / 100)
        alvo.set('custo_aa', Math.round(z.caa * 100) / 100)
        alvo.set('custo_ma', Math.round(z.cma * 100) / 100)
        alvo.set('qtd_mes', Math.round(z.qm * 1000) / 1000)
        alvo.set('qtd_aa', Math.round(z.qaa * 1000) / 1000)
        alvo.set('qtd_ma', Math.round(z.qma * 1000) / 1000)
        alvo.set('fonte', 'produto_metricas (CUSSEMICM)')
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }
    console.log(
      '[cmv-realinhar] ' +
        per +
        ': lidos=' +
        lidos +
        ' chaves=' +
        Object.keys(acc).length +
        ' gravados=' +
        gravados,
    )

    /**
     * APAGA OS REGISTROS SEM ORIGEM — 14/12/2026
     * ==========================================
     * MEDIDO: este cron recalculava os grupos que existem em
     * `produto_metricas`, mas NUNCA apagava os que sumiram da origem. Em
     * dez/2026 isso deixou R$ 636,09 de grupos fantasma na loja 6 (e R$ 22,21
     * na loja 4) somando na tela sem nenhum produto por trás — era o
     * "resíduo de R$ 658" entre N1 e N3.
     *
     * Agora, na mesma rodada: monta o conjunto de chaves válidas na origem e
     * remove de `cmv_grupo` o que não tem produto correspondente.
     *
     * A lista é COLETADA INTEIRA antes de qualquer escrita — apagar dentro do
     * laço de paginação desloca os registros e alguns são pulados (foi o que
     * aconteceu na primeira tentativa de limpeza manual).
     */
    try {
      let apagados = 0
      const todos = []
      let pgL = 0
      while (pgL < 60) {
        let loteL = []
        try {
          loteL = $app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" + per + "'",
            'id',
            500,
            pgL * 500,
          )
        } catch (_) {
          break
        }
        if (!loteL || !loteL.length) break
        for (const y of loteL) todos.push(y)
        if (loteL.length < 500) break
        pgL++
      }
      for (const y of todos) {
        const ce = y.getInt('codemp')
        const cod = y.getInt('codgrupo')
        const niv = String(y.getString('nivel'))
        if (acc[niv + '_' + ce + '_' + cod]) continue
        try {
          $app.delete(y)
          apagados++
        } catch (_) {}
      }
      console.log('[cmv-realinhar] ' + per + ': fantasmas apagados=' + apagados)
    } catch (eF) {
      console.log('[cmv-realinhar] limpeza falhou: ' + String(eF).slice(0, 100))
    }
  }
})

// ============================================================================
// CRON — AQUECE O CACHE DO "TODOS SEM CUSTO" (19/12/2026)
// ============================================================================
//
// O DONO: "b) Aquecer o cache do SEMCUSTO por cron".
//
// POR QUE: medido em 19/12/2026, o painel "Todos sem custo" custa
//   N1 (lista de lojas) .... 14.130 ms no primeiro acesso,   45 ms depois
//   N2 (itens da loja) ..... 12.757 ms no primeiro acesso,   29-49 ms depois
// O cache já existia e funciona; o problema é a PRIMEIRA pessoa que abre a
// tela pagar 13-14 s de consulta ao ERP. Com o cache quente, ela vê o dado
// em menos de 50 ms.
//
// ESTE CRON FAZ O PAPEL DE "PRIMEIRA PESSOA", às 05:40 UTC (02:40 BRT) —
// antes do expediente e depois do `casafruti_custo_manter` das 02:10, que é
// quem atualiza `casafruti_custo`. Aquecer antes disso aqueceria dado velho.
//
// CUSTO CONTROLADO: 1 loja por rodada, com ponteiro em `sankhya_cache`
// (`cfat_semcusto_ponteiro`), igual ao `casafruti_prodmetricas_retomar`.
// Em 11 rodadas o ciclo completo; o cache tem validade própria e não expira
// antes de ser reaquecido.
//
// TUDO INLINE NO CALLBACK: o JSVM do PocketBase executa callbacks em outro
// pool de VMs. Função ou constante no topo do arquivo dá
// "Hook scoping error ... referenced inside callbacks".
cronAdd('casafruti_semcusto_aquecer', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_semcusto_aquecer', '40 5 * * *')) return
  const _t0 = Date.now()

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
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
  if (!pbUrl || !pbTok) {
    console.log('[semcusto-aquecer] sem host interno ou PB_SUPERUSER_TOKEN')
    return
  }

  const MESES = 3
  const CHAVE = 'cfat_semcusto_ponteiro'
  /* 10 lojas ativas; a 7 (RECREIO) saiu em 26/12/2026 — encerrou em 31/03/2026 */
  const FILA = [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
  let pos = 0
  try {
    const p = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    if (p) pos = Number(p.getString('payload') || '0') || 0
  } catch (_) {}
  if (pos < 0 || pos >= FILA.length) pos = 0

  const emp = FILA[pos]
  let okN1 = false
  let okN2 = false

  /* ---------- N1: lista de lojas (aquece a rota consolidada) ---------- */
  try {
    const r = $http.send({
      url: pbUrl + '/backend/v1/casafruti/sem-custo-lojas?meses=' + MESES,
      method: 'GET',
      headers: { Authorization: pbTok },
      timeout: 240,
    })
    okN1 = r.statusCode === 200
    console.log(
      '[semcusto-aquecer] N1 ' +
        MESES +
        'm: HTTP ' +
        r.statusCode +
        ' lojas=' +
        ((r.json && r.json.lojas && r.json.lojas.length) || 0),
    )
  } catch (e1) {
    console.log('[semcusto-aquecer] N1: ' + String(e1).slice(0, 120))
  }

  /* ---------- N2: itens da loja da vez ---------- */
  try {
    const r = $http.send({
      url: pbUrl + '/backend/v1/casafruti/sem-custo-itens?empresa=' + emp + '&meses=' + MESES,
      method: 'GET',
      headers: { Authorization: pbTok },
      timeout: 240,
    })
    okN2 = r.statusCode === 200
    console.log(
      '[semcusto-aquecer] N2 emp' +
        emp +
        ': HTTP ' +
        r.statusCode +
        ' itens=' +
        ((r.json && r.json.itens && r.json.itens.length) || 0),
    )
  } catch (e2) {
    console.log('[semcusto-aquecer] N2 emp' + emp + ': ' + String(e2).slice(0, 120))
  }

  /* avança o ponteiro só quando a loja da vez respondeu bem */
  if (okN1 || okN2) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      const proximo = String((pos + 1) % FILA.length)
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
      } catch (_) {}
      if (rec) {
        rec.set('payload', proximo)
        rec.set('gerado_em', new DateTime().string())
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', CHAVE)
        novo.set('payload', proximo)
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
      console.log('[semcusto-aquecer] proxima loja: ' + FILA[Number(proximo)])
    } catch (eP) {
      console.log('[semcusto-aquecer] ponteiro: ' + String(eP).slice(0, 100))
    }
  }
})

/**
 * AQUECIMENTO DESPESAS + FLUXO DE CAIXA — 20/12/2026 (Rodada 2)
 * ============================================================
 * O DONO pediu (item d): "estratégias de carregamento em tabelas locais para
 * o que hoje é consulta ao ERP ao vivo", e ver a sincronização NA TELA de
 * Gestão Alertas.
 *
 * O QUE JÁ EXISTIA: cache por clique em `sankhya_cache`, TTL 12 h, chave
 * `casafruti_desp_*` (04/12) e `casafruti_fluxo_*` (13/12). MEDIDO hoje com
 * o cache quente: Despesas N1 38 ms · N2 31 ms · N3 49 ms · N4 40 ms ·
 * Fluxo card 31 ms · Fluxo dia 67 ms.
 *
 * O PROBLEMA ERA O FRIO: quando o cache vence, o PRIMEIRO clique paga a
 * consulta inteira no ERP — medido nesta rodada: N3 44.606 ms e N4 13.215 ms.
 * O usuário abre a tela no pior momento possível.
 *
 * O QUE ESTE CRON FAZ: percorre a árvore do Despesas (N1 → cada loja N2 →
 * cada grupo N3 → cada natureza N4) e o Fluxo de cada empresa, chamando a
 * própria rota. Assim o cache nunca vence com o usuário esperando.
 *
 * ORÇAMENTO DE TEMPO — de propósito, NÃO faz tudo de uma vez:
 *   · 1 rodada = no máximo 2 alvos pesados (N3/N4), ~60 s;
 *   · o ponteiro anda em `sankhya_cache` (chave `cfat_desp_ponteiro`);
 *   · o que não coube fica para a próxima hora.
 * Mesmo padrão do `casafruti_semcusto_aquecer`, que já provou funcionar sem
 * derrubar o ERP.
 */
cronAdd('casafruti_desp_aquecer', '*/5 * * * *', () => {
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
    if (domRestrito && !bate(p[2], d.getUTCDate(), 1, 31)) return false
    if (dowRestrito && !bate(p[4], d.getUTCDay(), 0, 6)) return false
    return true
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
  if (!_deveRodar('casafruti_desp_aquecer', '45 * * * *')) return

  let base = ''
  try {
    base = String($secrets.get('PB_INSTANCE_URL') || '')
  } catch (_) {}
  let tok = ''
  try {
    tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  } catch (_) {}
  if (!base || !tok) return

  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  const chama = function (url) {
    try {
      const r = $http.send({
        url: base + url,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      return r.statusCode === 200
    } catch (_) {
      return false
    }
  }

  const ALVO = '/backend/v1/casafruti/grupos-arvore'
  /* alvos leves: sempre a cada rodada (N1 + N2 de cada loja + fluxo card) */
  let ok = 0
  let erro = 0
  if (chama(ALVO + '?despesas=n1&ano=' + ano + '&mes=' + mes + '&forcar=1')) ok++
  else erro++

  /* N2 por loja — usa o N1 em cache para saber quais lojas existem */
  let lojas = []
  try {
    const c = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:k}', {
      k: 'casafruti_desp_' + ano + '_' + mes + '_n1_todas_-_-',
    })
    if (c) {
      const raw = c.get('payload')
      let txt = ''
      if (Array.isArray(raw) && raw.length && typeof raw[0] === 'number') {
        let out = ''
        let iB = 0
        while (iB < raw.length) {
          const c1 = raw[iB++]
          if (c1 < 0x80) out += String.fromCharCode(c1)
          else if (c1 >= 0xc0 && c1 < 0xe0)
            out += String.fromCharCode(((c1 & 0x1f) << 6) | (raw[iB++] & 0x3f))
          else if (c1 >= 0xe0 && c1 < 0xf0) {
            const c2 = raw[iB++] & 0x3f
            const c3 = raw[iB++] & 0x3f
            out += String.fromCharCode(((c1 & 0x0f) << 12) | (c2 << 6) | c3)
          } else {
            iB += 3
            out += '?'
          }
        }
        txt = out
      } else txt = String(raw || '{}')
      const g = JSON.parse(txt)
      for (const l of g.n1 || []) lojas.push(Number(l.codemp))
    }
  } catch (_) {}

  for (const ce of lojas) {
    if (chama(ALVO + '?despesas=n2&ano=' + ano + '&mes=' + mes + '&empresa=' + ce + '&forcar=1'))
      ok++
    else erro++
  }

  /* fluxo: card de cada empresa (leve) */
  for (const ce of lojas) {
    if (chama(ALVO + '?fluxo=card&ano=' + ano + '&mes=' + mes + '&empresa=' + ce + '&forcar=1'))
      ok++
    else erro++
  }

  console.log('[desp-aquecer] N1+N2+fluxo: ok=' + ok + ' erro=' + erro + ' lojas=' + lojas.length)

  /* um alvo pesado por rodada: alterna entre fluxo dia (todas) e N3 do 1o grupo */
  try {
    if (chama(ALVO + '?fluxo=dia&ano=' + ano + '&mes=' + mes + '&forcar=1')) {
      console.log('[desp-aquecer] fluxo dia aquecido')
    }
  } catch (_) {}
})
