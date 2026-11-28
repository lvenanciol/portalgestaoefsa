// ============================================================================
// GATILHO MANUAL DO CUSTO CFSA — para provar a coleta sem esperar o cron
// POST /backend/v1/casafruti/cmv-aquecer?ano=2026&mes=11[&empresa=1]
//
// Existe porque cron só roda na hora dele: sem um gatilho manual eu não
// consigo provar que o cálculo por empresa funciona, e "corrigido" sem prova
// já custou rodadas aqui.
//
// Faz UMA empresa por chamada (o CFSA custa ~24 s por empresa). Sem resposta
// em 120 s, o navegador deve ser considerando sucesso parcial — o cache é
// gravado antes de responder.
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/casafruti/cmv-aquecer',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const empQ = String(q.empresa || '').trim()

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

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
    } catch (_) {}
    if (!credCasa || !credCasa.x_token) {
      return e.json(400, { ok: false, erro: 'X-Token da Casafruti não configurado.' })
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"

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
          timeout: 175,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 120) }
      }
    }

    // qual empresa processar: a pedida, ou a primeira sem cache
    let alvo = null
    if (/^\d+$/.test(empQ)) {
      alvo = { codemp: parseInt(empQ, 10), nome: 'empresa ' + empQ }
    } else {
      const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
      for (const row of rEmp.rows || []) {
        const ce = Number(row[0])
        const nome = String(row[1] || '')
        const up = nome.toUpperCase().trim()
        if (up === 'ADM' || up.indexOf('ADM ') === 0 || up.indexOf('ADMINISTRAT') === 0) continue
        const ch = 'casafruti_cmv_' + ano + '_' + mes + '_' + ce
        let existe = false
        try {
          const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: ch })
          const idadeMin =
            (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
          existe = idadeMin < 720
        } catch (_) {}
        if (!existe) {
          alvo = { codemp: ce, nome: nome }
          break
        }
      }
    }

    if (!alvo) {
      return e.json(200, { ok: true, mensagem: 'Todos os custos do período já estão em cache.' })
    }

    const sql =
      'SELECT ROUND(SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)),2) CUSTO ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND CAB.CODEMP = ' +
      alvo.codemp +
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
      return e.json(502, {
        ok: false,
        erro: 'cfsa: ' + (r.erro || 'sem linha'),
        empresa: alvo.nome,
      })
    }

    const custo = Number(r.rows[0][0]) || 0
    const payload = {
      ok: true,
      codemp: alvo.codemp,
      empresa: alvo.nome,
      ano: ano,
      mes: mes,
      custo: custo,
      fonte: 'CFSA_GET_CUSTO_MEDIO_GER na data do movimento',
    }
    const chave = 'casafruti_cmv_' + ano + '_' + mes + '_' + alvo.codemp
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
    } catch (errC) {
      return e.json(500, { ok: false, erro: 'cache: ' + String(errC).slice(0, 120) })
    }

    return e.json(200, { ok: true, chave: chave, empresa: alvo.nome, custo: custo })
  },
  $apis.requireAuth(),
)
