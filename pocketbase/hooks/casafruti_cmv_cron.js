// ============================================================================
// CRON — CUSTO DE CMV PELO CFSA (a regra do ERP), POR EMPRESA
//
// O PROBLEMA (medido em 27/11/2026)
// A SQL oficial do ERP calcula o custo assim:
//   CFSA_GET_CUSTO_MEDIO_GER(CODPROD, CAB.DTNEG, CODEMP, CONTROLE)
// Isto é: custo NA DATA do movimento. É diferente de AVG(TGFCUS.CUSMED), que
// é o custo médio histórico — e por isso o CMV da tela não casava com o ERP.
//
// Medido: a função custa ~24 s POR EMPRESA. Rodar as 9 lojas dentro de uma
// requisição passa dos 240 s e devolve vazio. Foi por isso que o card acabou
// ficando com o custo aproximado.
//
// A SOLUÇÃO
// Exportar esse custo em segundo plano, uma empresa por vez, e guardar em
// `sankhya_cache`. O card lê o valor pronto — instantâneo e exato.
//
// COMO RODA
// A cada 30 min. Em cada rodada: descobre quais (empresa, mês) ainda faltam,
// roda uma por vez com orçamento de tempo, e para quando o orçamento acaba.
// A próxima rodada continua de onde parou. Se todas já estiverem cacheadas,
// não faz nada.
//
// Chave: `casafruti_cmv_<ano>_<mes>_<codemp>`
// ============================================================================

cronAdd('casafruti_cmv_cfsa', '*/30 * * * *', () => {
  const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
  const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
  if (!edgeUrl || !edgeSecret) {
    console.log('[cmv-cfsa] sem PGE_EDGE_URL — nada a fazer')
    return
  }

  // credenciais da Casafruti
  let credCasa = null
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
      credCasa = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (_) {
    credCasa = null
  }
  if (!credCasa || !credCasa.x_token) {
    console.log('[cmv-cfsa] X-Token da Casafruti ausente')
    return
  }

  const rodar = function (sql) {
    try {
      const res = $http.send({
        url: edgeUrl,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: credCasa,
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
        timeout: 90,
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const d = res.json || {}
      const rb = (d.data && d.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: String(err).slice(0, 100) }
    }
  }

  // períodos a cobrir: mês atual e o anterior (os comparativos da tela)
  const agora = new Date()
  const anoA = agora.getFullYear()
  const mesA = agora.getMonth() + 1
  const anoB = mesA === 1 ? anoA - 1 : anoA
  const mesB = mesA === 1 ? 12 : mesA - 1
  const alvos = [
    { ano: anoA, mes: mesA },
    { ano: anoB, mes: mesB },
  ]

  // empresas: as que têm movimento de venda nos períodos
  let empresas = []
  try {
    const listaEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    if (listaEmp.rows) {
      for (const row of listaEmp.rows) {
        const ce = row[0]
        const nome = String(row[1] || '')
          .toUpperCase()
          .trim()
        if (nome === 'ADM' || nome.indexOf('ADM ') === 0 || nome.indexOf('ADMINISTRAT') === 0)
          continue
        empresas.push({ codemp: Number(ce), nome: String(row[1] || '') })
      }
    }
  } catch (_) {}

  if (!empresas.length) {
    console.log('[cmv-cfsa] nenhuma empresa elegível')
    return
  }

  let feitos = 0
  let pulados = 0
  let falhas = 0
  const inicioRodada = Date.now()
  const ORCAMENTO_MS = 150000 // 150 s: cabe 1 ou 2 empresas por rodada

  for (const per of alvos) {
    const mm = String(per.mes).padStart(2, '0')
    const proxMes = per.mes === 12 ? '01' : String(per.mes + 1).padStart(2, '0')
    const anoFim = per.mes === 12 ? per.ano + 1 : per.ano
    const ini = "TO_DATE('01/" + mm + '/' + per.ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"

    for (const emp of empresas) {
      // tempo esgotado: a próxima rodada continua
      if (Date.now() - inicioRodada > ORCAMENTO_MS) {
        console.log('[cmv-cfsa] orçamento de tempo esgotado — continua na próxima rodada')
        console.log('[cmv-cfsa] rodada: feitos=' + feitos + ' pulados=' + pulados)
        return
      }

      const chave = 'casafruti_cmv_' + per.ano + '_' + per.mes + '_' + emp.codemp

      // já cacheado? pula (o mês fechado não muda; o corrente é recalculado
      // a cada 12 h para acompanhar notas novas)
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          const idadeMin =
            (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
          if (idadeMin < 720) {
            pulados++
            continue
          }
        }
      } catch (_) {}

      const sql =
        'SELECT ROUND(SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)),2) CUSTO ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        '  AND CAB.CODEMP = ' +
        emp.codemp +
        '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
        '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
        '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
        "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
        '                               AND X.DTNEG >= ' +
        ini +
        '                               AND X.DTNEG < ' +
        fim +
        ' ) ) )'

      const r = rodar(sql)
      if (r.erro || !r.rows || !r.rows.length) {
        falhas++
        console.log(
          '[cmv-cfsa] falha ' +
            emp.nome +
            ' ' +
            per.mes +
            '/' +
            per.ano +
            ': ' +
            (r.erro || 'sem linha'),
        )
        continue
      }

      const custo = Number(r.rows[0][0]) || 0
      const payload = {
        ok: true,
        codemp: emp.codemp,
        empresa: emp.nome,
        ano: per.ano,
        mes: per.mes,
        custo: custo,
        fonte: 'CFSA_GET_CUSTO_MEDIO_GER na data do movimento',
      }

      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        } catch (_) {}
        if (rec) {
          rec.set('payload', JSON.stringify(payload))
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chave)
          novo.set('payload', JSON.stringify(payload))
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
        }
        feitos++
      } catch (errC) {
        falhas++
        console.log('[cmv-cfsa] save falhou ' + chave + ': ' + String(errC).slice(0, 90))
      }
    }
  }

  console.log('[cmv-cfsa] rodada: feitos=' + feitos + ' pulados=' + pulados + ' falhas=' + falhas)
})
