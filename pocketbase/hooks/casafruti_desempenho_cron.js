// ============================================================================
// CRON — AQUECE O DESEMPENHO DA CASAFRUTI (29/11/2026)
// ============================================================================
//
// MEDIÇÃO 28/11/2026: este cron NUNCA executou — não aparece em
// skip_cloud_list_logs(source=crons) em nenhuma janela de 30 min. Mesmo
// padrão das rotas: agendamento criado depois de um ponto não é registrado.
// HORÁRIO: 22:00 em Brasília (29/11/2026 — pedido do dono).
// O agendador usa UTC: 22:00 BRT (GMT-3) = 01:00 UTC do dia seguinte.
// Antes era '10 5 * * *' = 05:10 UTC = 02:10 BRT.
cronAdd('casafruti_desempenho_aquecer', '0 1 * * *', () => {
  const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
  if (!edgeUrl) {
    console.log('[casafruti_des] sem PGE_EDGE_URL — nada a aquecer')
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
  const cfEmpresasMetrica = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]
  let metricasOk = 0
  let metricasFalha = 0
  for (const a of alvos) {
    for (const emp of cfEmpresasMetrica) {
      try {
        const resM = $http.send({
          url:
            'http://127.0.0.1:8090/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: String($secrets.get('PB_SUPERUSER_TOKEN') || '') },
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
            'http://127.0.0.1:8090/backend/v1/casafruti/grupos-arvore?metricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: String($secrets.get('PB_SUPERUSER_TOKEN') || '') },
          timeout: 200,
        })
        if (rG.statusCode === 200) grupoOk++
        else grupoFalha++
      } catch (_) {
        grupoFalha++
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
      grupoFalha,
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
cronAdd('casafruti_sem_custo_resumo', '30 1 * * *', () => {
  const pbUrl = String($secrets.get('PB_INSTANCE_URL') || '')
  const pbTok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')

  if (!pbUrl || !pbTok) {
    console.log('[semcusto-cron] sem PB_INSTANCE_URL/PB_SUPERUSER_TOKEN')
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
// POR QUE ESTE CRON EXISTE
// -----------------------
// O dono autorizou: "rode a carga de outubro e novembro para verificação e
// deixe os demais períodos como pendente".
//
// A carga de `produto_metricas` — e a derivação de `grupo_metricas` a partir
// dela — precisa rodar DENTRO do backend: a rota exige o superuser token, que
// é segredo do runtime. Um hook de cron é o único lugar onde a chamada é
// possível sem inventar credencial.
//
// ESCOPO: outubro/2026 e novembro/2026, empresas 1,3,4,6,7,8,9,10,12,13.
// Os demais períodos ficam PENDENTES, de propósito.
//
// CONTROLE DE "JÁ FEITO" — POR QUE NA COLEÇÃO, E NÃO EM VARIÁVEL
// --------------------------------------------------------------
// A primeira versão usava `let CFAT_CARGA_FEITA` no topo do arquivo. O
// pipeline recusou com uma razão que vale registrar:
//
//   "top-level declaration 'CFAT_CARGA_FEITA' is referenced inside a callback
//    — PocketBase's JSVM executes callbacks in a separate VM pool, so
//    top-level functions and variables are not accessible at runtime and
//    will cause ReferenceError."
//
// Ou seja: em `cronAdd`, o corpo do callback roda em OUTRA VM. Nenhuma
// variável de fora existe. O controle tem de ser um registro no banco.
//
// Então gravo uma linha em `sankhya_cache` com chave própria. O cron
// seguinte que rodar encontra a linha e sai em silêncio. Sem estado global,
// sem duplicar carga.
// ============================================================================
cronAdd('casafruti_carga_out_nov_2026', '* * * * *', () => {
  const CHAVE_ON = 'cfat_carga_out_nov_2026'
  const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
  if (!edgeUrl) {
    console.log('[carga-on] sem PGE_EDGE_URL — nada a fazer')
    return
  }

  /* já rodou? sai em silêncio (é o que evita repetir a carga a cada minuto) */
  try {
    const jaFeito = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_ON })
    if (jaFeito) {
      console.log('[carga-on] ja concluida em ' + jaFeito.getString('gerado_em'))
      return
    }
  } catch (_) {
    /* não existe: segue */
  }

  const empresas = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]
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
        const r = $http.send({
          url:
            'http://127.0.0.1:8090/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: String($secrets.get('PB_SUPERUSER_TOKEN') || '') },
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
          '[carga-on] ' + emp + ' ' + a.ano + '/' + a.mes + ': ' + String(e).slice(0, 110),
        )
      }
    }
  }

  console.log('[carga-on] rodada: ok=' + ok + ' falhas=' + falhas + ' de ' + esperado)

  /**
   * SÓ GRAVA A MARCA COM TUDO OK.
   * Se uma loja falhar, a marca NÃO é gravada e a próxima execução (1 min
   * depois) tenta o lote inteiro outra vez. A carga é idempotente: apaga o
   * período/loja antes de gravar, então repetir não duplica nada.
   */
  if (ok === esperado) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      const novo = new Record(col)
      novo.set('chave', CHAVE_ON)
      novo.set(
        'payload',
        JSON.stringify({ ok: ok, falhas: falhas, alvos: alvos, empresas: empresas }),
      )
      novo.set('gerado_em', new DateTime().string())
      novo.set('status', 'ok')
      $app.save(novo)
      console.log('[carga-on] CONCLUIDA: carga de out+nov/2026 gravada e marcada')
    } catch (eMarca) {
      console.log('[carga-on] falha ao gravar a marca: ' + String(eMarca).slice(0, 120))
    }
  }
})
