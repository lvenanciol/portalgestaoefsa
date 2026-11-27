// Fase 5 — Proxy Sankhya do PGE via edge do Foldbox (egress autorizado).
// O pod Skip não tem IP na allowlist do app OAuth Sankhya (401
// invalid_client provado 18/10; teste direto do Supabase OK 19:32).
// Fluxo: hook (admin-only) → edge sankhya-proxy-pge (Foldbox, IPs
// Supabase autorizados) → Sankhya. Autenticação da edge: header
// X-PGE-Secret com o segredo compartilhado PGE_PROXY_SECRET.

routerAdd(
  'POST',
  '/backend/v1/sankhya/proxy',
  (e) => {
    const body = e.requestInfo().body || {}
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    // Somente Admin chama o proxy
    let isAdmin = false
    try {
      const g = $app.findRecordById('grupos_permissao', auth.getString('grupo_id'))
      isAdmin = g.getString('nome') === 'Admin'
    } catch (_) {}
    if (!isAdmin && !e.hasSuperuserAuth()) {
      throw new ForbiddenError('Acesso restrito a administradores.')
    }

    const op = String(body.op || '')
    if (!op) return e.badRequestError('op é obrigatório')
    const payload = body.payload || {}

    // ------------------------------------------------------------------
    // CONECTOR POR EMPRESA — 26/11/2026
    // Extrafruti usa as variáveis históricas; Casafruti exige as próprias,
    // porque é OUTRO banco Sankhya e a credencial de uma não abre a outra.
    // Sem a edge da Casafruti a rota responde 502 com o motivo, em vez de
    // cair silenciosamente no banco da Extrafruti (o que misturaria dados).
    // ------------------------------------------------------------------
    const qp = e.requestInfo().query || {}
    const empresa = String(body.empresa || qp.empresa || 'extrafruti').toLowerCase()
    const ehCasa = empresa === 'casafruti' || empresa === 'casa'

    // ------------------------------------------------------------------
    // UMA EDGE PARA AS DUAS EMPRESAS — opção A (definida com o dono)
    //
    // A MESMA edge (PGE_EDGE_URL / PGE_PROXY_SECRET) atende Extrafruti e
    // Casafruti. Ela já tem as credenciais da Extrafruti dentro dela e passa
    // a receber as da Casafruti em `credenciais` no corpo.
    //
    // Se por algum motivo existirem as variáveis dedicadas da Casafruti
    // (PGE_EDGE_URL_CASAFRUTI), elas têm prioridade — permite migrar para
    // duas edges sem mexer em código. Sem elas, cai na edge principal.
    // ------------------------------------------------------------------
    const edgeUrlCasaDedicada = $secrets.get('PGE_EDGE_URL_CASAFRUTI') || ''
    const edgeSecretCasaDedicado = $secrets.get('PGE_PROXY_SECRET_CASAFRUTI') || ''
    const edgeUrl = ehCasa
      ? edgeUrlCasaDedicada || $secrets.get('PGE_EDGE_URL') || ''
      : $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = ehCasa
      ? edgeSecretCasaDedicado || $secrets.get('PGE_PROXY_SECRET') || ''
      : $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, {
        ok: false,
        empresa: ehCasa ? 'Casafruti' : 'Extrafruti',
        conector_pronto: false,
        erro: 'Proxy não configurado (PGE_EDGE_URL/PGE_PROXY_SECRET).',
      })
    }

    // ------------------------------------------------------------------
    // CREDENCIAIS DO CONECTOR (26/11/2026)
    //
    // A edge atual tem as credenciais da Extrafruti FIXAS no código dela.
    // Para a Casafruti funcionar com UMA edge só (opção A acordada com o
    // dono), a edge passa a receber as credenciais daquele banco junto com
    // `empresa` no topo do corpo.
    //
    // A EXTRAFRUTI CONTINUA IDÊNTICA: para ela NADA é enviado e a edge usa as
    // credenciais que já tem — preserva o que está funcionando em produção.
    // ------------------------------------------------------------------
    let credCasa = null
    if (ehCasa) {
      try {
        const cfgRec = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        // Leitura em quatro caminhos (bug 26/11/2026: `get('config')` nem
        // sempre devolve objeto no JSVM e isso zerava todas as credenciais).
        let cc = {}
        if (cfgRec) {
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
        }
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && !s.startsWith('••••') ? s : ''
        }
        credCasa = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          client_id: limpo(cc.client_id),
          client_secret: limpo(cc.client_secret),
          appkey: limpo(cc.appkey),
          token: limpo(cc.token),
          x_token: limpo(cc.x_token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      } catch (_) {
        credCasa = null
      }
    }

    let resposta
    try {
      const res = $http.send({
        url: edgeUrl,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
        body: JSON.stringify(
          credCasa
            ? {
                op: op,
                empresa: 'casafruti',
                credenciais: credCasa,
                // 27/11/2026 — diagnóstico cruzado: permite à edge testar o
                // X-Token desta empresa com o app OAuth já autorizado.
                x_token: String(body.x_token || ''),
                payload: payload,
              }
            : {
                op: op,
                empresa: 'extrafruti',
                x_token: String(body.x_token || ''),
                payload: payload,
              },
        ),
        timeout: 45,
      })
      let parsed = null
      try {
        parsed = res.json
      } catch (_) {
        parsed = { raw: String(res.body).slice(0, 2000) }
      }
      resposta = { status: res.statusCode, data: parsed }
    } catch (err) {
      $app.logger().error('sankhya_proxy: erro na edge', 'error', String(err))
      return e.json(502, { ok: false, erro: 'Falha na edge proxy: ' + String(err) })
    }

    // Auditoria da operação (best-effort)
    try {
      const id = $security.randomString(15)
      $app
        .db()
        .newQuery(
          "INSERT INTO auditoria (id, usuario_id, usuario_email, acao, modulo, detalhe, created, updated) VALUES ({:id}, {:uid}, {:uemail}, 'sankhya_proxy', 'financeiro', {:det}, {:now}, {:now})",
        )
        .bind({
          id: id,
          uid: auth.id,
          uemail: auth.getString('email'),
          det: op + (payload.serviceName ? ' ' + payload.serviceName : ''),
          now: new DateTime().string(),
        })
        .execute()
    } catch (_) {}

    const d = resposta.data || {}
    return e.json(200, {
      ok: resposta.status === 200 && d.ok !== false,
      empresa: ehCasa ? 'Casafruti' : 'Extrafruti',
      via: d.via || null,
      status: resposta.status,
      data: d.data !== undefined ? d.data : d,
    })
  },
  $apis.requireAuth(),
)
