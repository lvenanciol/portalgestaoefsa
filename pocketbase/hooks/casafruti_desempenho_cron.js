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
          headers: { Authorization: $app.superuserToken() },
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
   * Custo medido: grupo 11-100 s e CMV 9-61 s por empresa. Com produto
   * (~50 s), o total fica em ~150 s por empresa × 10 × 2 meses ≈ 50 min.
   * O cron já roda com timeout de 200 s por chamada.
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
          headers: { Authorization: $app.superuserToken() },
          timeout: 200,
        })
        if (rG.statusCode === 200) grupoOk++
        else grupoFalha++
      } catch (_) {
        grupoFalha++
      }
      try {
        const rC = $http.send({
          url:
            'http://127.0.0.1:8090/backend/v1/casafruti/grupos-arvore?cmv=carga&empresa=' +
            emp +
            '&ano=' +
            a.ano +
            '&mes=' +
            a.mes,
          method: 'GET',
          headers: { Authorization: $app.superuserToken() },
          timeout: 200,
        })
        if (rC.statusCode === 200) cmvOk++
        else cmvFalha++
      } catch (_) {
        cmvFalha++
      }
    }
    console.log(
      '[casafruti_des] grupo ' +
        a.ano +
        '/' +
        a.mes +
        ': ok=' +
        grupoOk +
        ' falha=' +
        grupoFalha +
        ' | cmv: ok=' +
        cmvOk +
        ' falha=' +
        cmvFalha,
    )
  }

  for (const a of alvos) {
    try {
      // chama a própria rota do backend, que usa $http interno autenticado
      // como superuser — é o mesmo padrão do `varejo_aquecer_cache`.
      const res = $http.send({
        url:
          'http://127.0.0.1:8090/backend/v1/casafruti/desempenho?ano=' +
          a.ano +
          '&mes=' +
          a.mes +
          '&forcar=1',
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: $secrets.get('PB_SUPERUSER_TOKEN') || '',
        },
        timeout: 170,
      })
      if (res.statusCode === 200) {
        ok++
        console.log('[casafruti_des] aquecido ' + a.mes + '/' + a.ano)
      } else {
        falhas++
        console.log('[casafruti_des] HTTP ' + res.statusCode + ' em ' + a.mes + '/' + a.ano)
      }
    } catch (err) {
      falhas++
      console.log('[casafruti_des] falha ' + a.mes + '/' + a.ano + ': ' + String(err).slice(0, 140))
    }
  }

  console.log('[casafruti_des] rodada: ok=' + ok + ' falhas=' + falhas)

  // ==========================================================================
  // CUSTO DE CMV PELO CFSA — a regra oficial do ERP (28/11/2026)
  //
  // POR QUE DENTRO DESTE CRON
  // A SQL do ERP calcula o custo com
  //   CFSA_GET_CUSTO_MEDIO_GER(CODPROD, DTNEG, CODEMP, CONTROLE)
  // — custo NA DATA do movimento, diferente de AVG(TGFCUS.CUSMED), que é o
  // custo médio histórico e por isso dava CMV diferente do ERP.
  //
  // Medido: a função custa ~24 s POR EMPRESA. Com 9 lojas passa dos 240 s e
  // a rota devolve vazio. Por isso o cálculo não pode viver numa requisição.
  //
  // Tentei antes criar uma rota própria (`cmv-aquecer`) e um arquivo de cron
  // novo: **este backend não registra rota nova em deploy** (ver
  // artifacts/chamado-skip-hooks.md). O único caminho que funciona é usar um
  // cron que JÁ está carregado — este.
  //
  // COMO PROTEGE O TEMPO
  // Cada empresa é gravada assim que fica pronta. Se o orçamento estourar, o
  // que já foi salvo fica salvo e a rodada seguinte continua de onde parou.
  //
  // CHAVE: casafruti_cmv_<ano>_<mes>_<codemp> — é a que o hook de desempenho
  // já lê (campo `cmv_fonte` = 'cfsa' quando encontra).
  // ==========================================================================
  const cfEdge = $secrets.get('PGE_EDGE_URL') || ''
  const cfSecret = $secrets.get('PGE_PROXY_SECRET') || ''
  if (!cfEdge || !cfSecret) {
    console.log('[cmv-cfsa] sem proxy configurado — pulando')
    return
  }

  let cfCred = null
  try {
    const cfgRec = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfgRec) {
      let cc = {}
      try {
        const s1 = cfgRec.getString('config')
        if (s1) cc = JSON.parse(s1)
      } catch (_) {}
      if (!cc || !Object.keys(cc).length) {
        try {
          const o1 = cfgRec.get('config')
          if (o1 && typeof o1 === 'object') cc = o1
          else if (typeof o1 === 'string' && o1) cc = JSON.parse(o1)
        } catch (_) {}
      }
      const limpo = function (v) {
        const s = String(v || '').trim()
        return s && s.indexOf('•') === -1 ? s : ''
      }
      cfCred = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (_) {}

  if (!cfCred || !cfCred.x_token) {
    console.log('[cmv-cfsa] X-Token da Casafruti ausente — pulando')
    return
  }

  const cfRodar = function (sql) {
    try {
      const res = $http.send({
        url: cfEdge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': cfSecret },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cfCred,
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
        timeout: 150,
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const d = res.json || {}
      const rb = (d.data && d.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: String(err).slice(0, 110) }
    }
  }

  // empresas elegíveis (fora os ADM)
  let cfEmpresas = []
  try {
    const rE = cfRodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    for (const row of rE.rows || []) {
      const ce = Number(row[0])
      const nome = String(row[1] || '')
      const up = nome.toUpperCase().trim()
      if (up === 'ADM' || up.indexOf('ADM ') === 0 || up.indexOf('ADMINISTRAT') === 0) continue
      cfEmpresas.push({ codemp: ce, nome: nome })
    }
  } catch (_) {}

  if (!cfEmpresas.length) {
    console.log('[cmv-cfsa] nenhuma empresa elegível')
    return
  }

  const cfInicio = Date.now()
  const CF_ORCAMENTO_MS = 300000 // 5 min: cabe ~9 empresas de ~24 s
  let cfFeitos = 0
  let cfPulados = 0
  let cfFalhas = 0

  /**
   * ⛔ BLOCO DE CMV DESATIVADO — 07/12/2026
   * =====================================
   * AUDITORIA DE FONTE DE CUSTO (regra do dono: só `casafruti_custo`, origem
   * `CFSA_GET_CUS_MED_SEM_ICMS`). Este laço violava a regra em três frentes:
   *
   *  1. FONTE PROIBIDA: chamava `CFSA_GET_CUSTO_MEDIO_GER` — o custo COM ICMS.
   *  2. RESULTADO ÓRFÃO: gravava em `sankhya_cache` na chave
   *     `casafruti_cmv_<ano>_<mes>_<emp>`, que NINGUÉM lê desde 02/12 — o
   *     hook de desempenho passou a ler a tabela `casafruti_cmv_grupo`.
   *     Conferi: 34 registros nessa chave, zero leituras no código.
   *  3. CUSTO DE ERP DIÁRIO: ~24 s × 11 empresas, todos os dias, para
   *     produzir dado que ninguém consome.
   *
   * O custo do CMV é alimentado corretamente por
   * `grupos-arvore?cmv=carga`, que grava `casafruti_cmv_grupo` com
   * `fonte = 'CUSSEMICM (casafruti_custo)'`.
   *
   * Se um dia for reativar: use `CFSA_GET_CUS_MED_SEM_ICMS` e grave em
   * `casafruti_cmv_grupo`, nunca no cache.
   */
  const CF_CMV_ATIVO = false
  const alvosCmv = CF_CMV_ATIVO ? alvos : []

  for (const alvo of alvosCmv) {
    const cfMM = String(alvo.mes).padStart(2, '0')
    const cfProx = alvo.mes === 12 ? '01' : String(alvo.mes + 1).padStart(2, '0')
    const cfAnoFim = alvo.mes === 12 ? alvo.ano + 1 : alvo.ano
    const cfIni = "TO_DATE('01/" + cfMM + '/' + alvo.ano + "','DD/MM/YYYY')"
    const cfFim = "TO_DATE('01/" + cfProx + '/' + cfAnoFim + "','DD/MM/YYYY')"

    for (const emp of cfEmpresas) {
      if (Date.now() - cfInicio > CF_ORCAMENTO_MS) {
        console.log('[cmv-cfsa] orçamento esgotado — continua na próxima rodada')
        console.log(
          '[cmv-cfsa] feitos=' + cfFeitos + ' pulados=' + cfPulados + ' falhas=' + cfFalhas,
        )
        return
      }

      const cfChave = 'casafruti_cmv_' + alvo.ano + '_' + alvo.mes + '_' + emp.codemp

      // mês fechado: uma vez gravado, não recalcula nas próximas 20 h.
      // mês corrente: recalcula sempre, porque recebe nota nova o dia todo.
      const ehMesCorrente = alvo.ano === ano && alvo.mes === mes
      if (!ehMesCorrente) {
        let jaTem = false
        try {
          const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: cfChave })
          const idadeMin =
            (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
          jaTem = idadeMin < 1200
        } catch (_) {}
        if (jaTem) {
          cfPulados++
          continue
        }
      }

      const sqlCf =
        'SELECT ROUND(SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)),2) CUSTO ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
        cfIni +
        ' AND CAB.DTNEG < ' +
        cfFim +
        '  AND CAB.CODEMP = ' +
        emp.codemp +
        '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
        '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
        '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
        "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
        '                               AND X.DTNEG >= ' +
        cfIni +
        '                               AND X.DTNEG < ' +
        cfFim +
        ' ) ) )'

      const rCf = cfRodar(sqlCf)
      if (rCf.erro || !rCf.rows || !rCf.rows.length) {
        cfFalhas++
        console.log(
          '[cmv-cfsa] falha ' +
            emp.nome +
            ' ' +
            alvo.mes +
            '/' +
            alvo.ano +
            ': ' +
            (rCf.erro || 'sem linha'),
        )
        continue
      }

      const cfCusto = Number(rCf.rows[0][0]) || 0
      const cfPayload = JSON.stringify({
        ok: true,
        codemp: emp.codemp,
        empresa: emp.nome,
        ano: alvo.ano,
        mes: alvo.mes,
        custo: cfCusto,
        fonte: 'CFSA_GET_CUSTO_MEDIO_GER na data do movimento (cron)',
      })

      try {
        const colCf = $app.findCollectionByNameOrId('sankhya_cache')
        let recCf = null
        try {
          recCf = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: cfChave })
        } catch (_) {}
        if (recCf) {
          recCf.set('payload', cfPayload)
          recCf.set('gerado_em', new DateTime().string())
          recCf.set('status', 'ok')
          $app.save(recCf)
        } else {
          const novoCf = new Record(colCf)
          novoCf.set('chave', cfChave)
          novoCf.set('payload', cfPayload)
          novoCf.set('gerado_em', new DateTime().string())
          novoCf.set('status', 'ok')
          $app.save(novoCf)
        }
        cfFeitos++
      } catch (errCf) {
        cfFalhas++
        console.log('[cmv-cfsa] save falhou ' + cfChave + ': ' + String(errCf).slice(0, 90))
      }
    }
  }

  console.log(
    '[cmv-cfsa] rodada: feitos=' + cfFeitos + ' pulados=' + cfPulados + ' falhas=' + cfFalhas,
  )

  // ==========================================================================
  // CARGA DA TABELA DE CUSTO — (produto, empresa, data) — 29/11/2026
  //
  // Resolve a pendência do custo: a tela deixa de calcular custo no clique e
  // passa a ler `casafruti_custo`, que é preenchida aqui.
  //
  // O QUE SE COPIA DO ERP
  // TGFCUS já tem o que a função CFSA calcula: DTATUAL (data) e CUSSEMICM
  // (custo sem ICMS). VALIDADO em 180 comparações (20 produtos x 3 datas x 3
  // empresas): `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` é
  // idêntico a `CFSA_GET_CUS_MED_SEM_ICMS`, diferença < 0,005.
  //
  // VOLUME E ORÇAMENTO
  // TGFCUS tem ~96 mil linhas por empresa (14 empresas = 1,3 milhão). Por
  // isso a carga vai EM PARTES, por empresa, com orçamento de tempo e
  // `upsert` chave a chave. Se estourar, o que já entrou fica, e a próxima
  // rodada continua — nada é perdido.
  //
  // IDEMPOTENTE: o índice único (codprod, codemp, data_ref) faz a segunda
  // carga atualizar em vez de duplicar.
  // ==========================================================================
  const custoEdge = $secrets.get('PGE_EDGE_URL') || ''
  const custoSecret = $secrets.get('PGE_PROXY_SECRET') || ''
  if (!custoEdge || !custoSecret) {
    console.log('[custo-carga] sem proxy — pulando')
    return
  }
  if (!cfCred || !cfCred.x_token) {
    console.log('[custo-carga] sem credencial — pulando')
    return
  }

  const custoRodar = function (sql) {
    try {
      const res = $http.send({
        url: custoEdge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': custoSecret },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cfCred,
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
        timeout: 160,
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const d = res.json || {}
      const rb = (d.data && d.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: String(err).slice(0, 110) }
    }
  }

  let colCusto = null
  try {
    colCusto = $app.findCollectionByNameOrId('casafruti_custo')
  } catch (_) {
    colCusto = null
  }
  if (!colCusto) {
    console.log('[custo-carga] coleção casafruti_custo não existe (migração pendente)')
    return
  }

  const custoInicio = Date.now()
  const CUSTO_ORCAMENTO_MS = 240000 // 4 min por rodada
  let cGravadas = 0
  let cEmpresas = 0
  let cFalhas = 0

  for (const emp of cfEmpresas) {
    if (Date.now() - custoInicio > CUSTO_ORCAMENTO_MS) {
      console.log('[custo-carga] orçamento esgotado — continua na próxima rodada')
      break
    }

    // Uma consulta por empresa. `ROWNUM` limita o que o DbExplorer devolve
    // (ele corta em 5.000 linhas): pedimos em blocos ordenados por data
    // decrescente, que é o que a tela mais usa.
    let offsetData = ''
    let blocos = 0
    let terminou = false

    while (!terminou && blocos < 6) {
      if (Date.now() - custoInicio > CUSTO_ORCAMENTO_MS) break
      blocos++

      const sqlCusto =
        'SELECT CODPROD, CODEMP, TO_CHAR(DTATUAL,' +
        "'YYYY-MM-DD')" +
        ' D, CUSSEMICM, CUSMED, QTDNEG ' +
        'FROM ( SELECT C.CODPROD, C.CODEMP, C.DTATUAL, C.CUSSEMICM, C.CUSMED, C.QTDNEG ' +
        'FROM TGFCUS C WHERE C.CODEMP = ' +
        emp.codemp +
        (offsetData ? " AND C.DTATUAL < TO_DATE('" + offsetData + "','YYYY-MM-DD') " : ' ') +
        'ORDER BY C.DTATUAL DESC, C.CODPROD DESC ) WHERE ROWNUM <= 4500'

      const rCusto = custoRodar(sqlCusto)
      if (rCusto.erro || !rCusto.rows || !rCusto.rows.length) {
        if (rCusto.erro) {
          cFalhas++
          console.log('[custo-carga] ' + emp.nome + ' bloco ' + blocos + ': ' + rCusto.erro)
        }
        terminou = true
        break
      }

      // grava o bloco; a chave única garante que repetir não duplica
      let ultimaData = ''
      for (const row of rCusto.rows) {
        const codprod = Number(row[0])
        const codemp = Number(row[1])
        const dataRef = String(row[2] || '')
        if (!codprod || !codemp || !dataRef) continue
        ultimaData = dataRef
        try {
          const chaveBusca =
            'codprod = ' + codprod + ' && codemp = ' + codemp + " && data_ref = '" + dataRef + "'"
          let rec = null
          try {
            rec = $app.findFirstRecordByFilter('casafruti_custo', chaveBusca)
          } catch (_) {
            rec = null
          }
          if (rec) {
            // já existe: não regrava (custo histórico não muda)
            continue
          }
          const novo = new Record(colCusto)
          novo.set('codprod', codprod)
          novo.set('codemp', codemp)
          novo.set('data_ref', dataRef)
          novo.set('cussemicm', row[3] === null ? 0 : Number(row[3]))
          novo.set('cusmed', row[4] === null ? 0 : Number(row[4]))
          novo.set('qtdneg', row[5] === null ? 0 : Number(row[5]))
          $app.save(novo)
          cGravadas++
        } catch (errG) {
          cFalhas++
        }
      }

      cEmpresas++
      if (!ultimaData) terminou = true
      else offsetData = ultimaData

      if (rCusto.rows.length < 4500) terminou = true
    }
    console.log(
      '[custo-carga] ' + emp.nome + ': ' + blocos + ' bloco(s), acumulado ' + cGravadas + ' linhas',
    )
  }

  console.log(
    '[custo-carga] rodada: gravadas=' + cGravadas + ' empresas=' + cEmpresas + ' falhas=' + cFalhas,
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
