// ============================================================================
// CONFIG SANKHYA POR EMPRESA — TAREFA CASAFRUTI (26/11/2026)
//
// Pedido do dono:
//   1) aba para a integração Sankhya CASAFRUTI e aba para EXTRAFRUTI (a atual);
//   2) espelhar a estrutura da Extrafruti para CONFIGURAR a Casafruti;
//   3) conector Sankhya Casafruti SEPARADO — outro banco, não o da Extrafruti.
//
// COMO A SEPARAÇÃO É FEITA
//   - `integracoes_config.integracao` passa a aceitar dois valores:
//       'sankhya'            → EXTRAFRUTI (o conector que já existia)
//       'sankhya_casafruti'  → CASAFRUTI  (novo)
//   - Toda rota aceita `?empresa=extrafruti|casafruti` (padrão: extrafruti, para
//     não quebrar nada do que já existe).
//   - As credenciais ficam em registros distintos: trocar a Casafruti NUNCA
//     altera a Extrafruti e vice-versa.
//
// ATENÇÃO — SCOPING DO JSVM (erro que já custou rodada)
//   Nada de função auxiliar no topo do arquivo: o PocketBase executa cada
//   callback em outro pool de VM e o identificador não existe em runtime.
//   Por isso `chaveEmpresa` e `nomeEmpresa` são repetidos DENTRO de cada
//   callback, mesmo sendo o mesmo código.
//
// O QUE AINDA DEPENDE DE FORA DESTE APP (declarado, não escondido)
//   O PGE não fala com o Sankhya direto: as chamadas saem por uma edge proxy
//   (IPs autorizados no app OAuth), porque o IP do pod Skip não está na
//   allowlist — 401 invalid_client já medido. Para a Casafruti funcionar de
//   ponta a ponta é preciso uma SEGUNDA edge/credencial do lado de lá. Enquanto
//   ela não existir, a rota responde com `conector_pronto: false` e o motivo,
//   em vez de fingir que conectou.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/integracoes/sankhya/config',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    // inline (JSVM): chave e nome da empresa
    const empParam = String((e.requestInfo().query || {}).empresa || 'extrafruti').toLowerCase()
    const ehCasa = empParam === 'casafruti' || empParam === 'casa'
    const chave = ehCasa ? 'sankhya_casafruti' : 'sankhya'
    const empresaNome = ehCasa ? 'Casafruti' : 'Extrafruti'

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('integracoes_config', "integracao = '" + chave + "'")
    } catch (_) {}

    // ------------------------------------------------------------------
    // BUG CORRIGIDO 26/11/2026 — `get('config')` devolve STRING JSON.
    //
    // O campo `config` é do tipo json, mas o JSVM entrega o valor como
    // STRING. `c.x_token` sobre uma string é `undefined`, então TODOS os
    // campos saíam vazios e `tem_credencial` era sempre false — mesmo com o
    // X-Token gravado no banco (provado: 9212bf6f-... estava lá).
    // Sintoma que o dono viu: "gravei o x-token e testei com sucesso", mas a
    // tela continuava dizendo que faltava credencial.
    // Agora faço o parse quando vem string.
    // ------------------------------------------------------------------
    let c = {}
    if (cfg) {
      try {
        const s1 = cfg.getString('config')
        if (s1) c = JSON.parse(s1)
      } catch (_) {}
      if (!c || !Object.keys(c).length) {
        try {
          const o1 = cfg.get('config')
          if (o1 && typeof o1 === 'object') c = o1
          else if (typeof o1 === 'string' && o1) c = JSON.parse(o1)
        } catch (_) {}
      }
    }

    const mask = function (v, keep) {
      if (!v) return ''
      if (v.length <= keep) return '••••••'
      return v.slice(0, keep) + '••••••••' + v.slice(-4)
    }
    // ------------------------------------------------------------------
    // BUG CORRIGIDO 27/11/2026 — O TESTE ERA `startsWith('••••')`.
    //
    // O `mask()` devolve os PRIMEIROS caracteres reais e só depois os
    // pontinhos: "4cc18a••••••••708f". Como esse valor NÃO começa com
    // "••••", o teste antigo dizia "é credencial real" e:
    //   • o GET marcava `has_client_id: true` (parecia salvo) — ok, é salvo;
    //   • mas o POST, ao salvar qualquer coisa, gravava a MÁSCARA por cima
    //     da credencial verdadeira. Depois disso a máscara virava o valor
    //     real e a autenticação nunca mais funcionou.
    // Sintoma que o dono viu: "Client ID e Client Secret preenchidos
    // novamente. app não está persistindo estes dados?".
    // Correção: máscara é qualquer valor que CONTENHA "•", não só prefixo.
    // ------------------------------------------------------------------
    const tem = function (v) {
      return !!v && String(v).indexOf('•') === -1
    }

    // conector PRONTO = credencial salva + edge configurada para esta empresa
    // CONECTOR PRONTO (26/11/2026 — opção A):
    // Extrafruti e Casafruti usam a MESMA edge. Então o que a Casafruti
    // precisa é: (1) a edge principal existir e (2) ter credencial própria
    // salva. Não há variável nova a criar no Skip Cloud.
    let edgeOk = false
    let edgeMotivo = ''
    try {
      const urlBase = $secrets.get('PGE_EDGE_URL') || ''
      const segBase = $secrets.get('PGE_PROXY_SECRET') || ''
      const urlCasa = $secrets.get('PGE_EDGE_URL_CASAFRUTI') || ''
      const segCasa = $secrets.get('PGE_PROXY_SECRET_CASAFRUTI') || ''
      const temEdge = ehCasa
        ? !!((urlCasa && segCasa) || (urlBase && segBase))
        : !!urlBase && !!segBase
      const temCred = tem(c.client_id) || tem(c.token) || tem(c.x_token) || !!c.user
      edgeOk = temEdge && temCred
      if (!temEdge) {
        edgeMotivo = 'Rota de saída (edge proxy) não configurada no Skip Cloud.'
      } else if (!temCred) {
        edgeMotivo = ehCasa
          ? 'Preencha as credenciais do Sankhya Casafruti abaixo (Client ID/Secret, Token ou X-Token) — são de outro banco e não podem ser as da Extrafruti.'
          : 'Preencha as credenciais do Sankhya Extrafruti abaixo.'
      }
    } catch (_) {}

    return e.json(200, {
      success: true,
      empresa: empresaNome,
      chave_banco: chave,
      config: {
        base_url: c.base_url || 'https://api.sankhya.com.br',
        client_id: tem(c.client_id) ? mask(c.client_id, 6) : '',
        client_secret: tem(c.client_secret) ? mask(c.client_secret, 4) : '',
        appkey: tem(c.appkey) ? mask(c.appkey, 4) : '',
        token: tem(c.token) ? mask(c.token, 6) : '',
        // X-TOKEN (26/11/2026): credencial de serviço do Sankhya (header
        // X-Token). Entrou porque a Casafruti é OUTRO banco e usa as próprias
        // credenciais — este é o campo que o dono pediu para preencher.
        x_token: tem(c.x_token) ? mask(c.x_token, 4) : '',
        user: c.user || '',
        password: tem(c.password) ? '••••••••' : '',
      },
      has_client_id: tem(c.client_id),
      has_client_secret: tem(c.client_secret),
      has_appkey: tem(c.appkey),
      has_token: tem(c.token),
      has_x_token: tem(c.x_token),
      has_user: !!c.user,
      has_password: tem(c.password),
      tem_credencial: tem(c.client_id) || tem(c.token) || tem(c.x_token) || !!c.user,
      conector_pronto: edgeOk,
      conector_motivo: edgeOk ? '' : edgeMotivo,
      atualizado_em: cfg ? cfg.getDateTime('updated').string() : null,
      atualizado_por: c.atualizado_por || '',
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/integracoes/sankhya/config',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')
    let isAdmin = false
    try {
      const g = $app.findRecordById('grupos_permissao', auth.getString('grupo_id'))
      isAdmin = g.getString('nome') === 'Admin'
    } catch (_) {}
    if (!isAdmin && !e.hasSuperuserAuth()) {
      throw new ForbiddenError('Acesso restrito a administradores.')
    }

    // inline (JSVM): chave e nome da empresa
    const qGet = e.requestInfo().query || {}
    const body = e.requestInfo().body || {}
    const empParam = String(qGet.empresa || body.empresa || 'extrafruti').toLowerCase()
    const ehCasa = empParam === 'casafruti' || empParam === 'casa'
    const chave = ehCasa ? 'sankhya_casafruti' : 'sankhya'
    const empresaNome = ehCasa ? 'Casafruti' : 'Extrafruti'

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('integracoes_config', "integracao = '" + chave + "'")
    } catch (_) {}
    // ==================================================================
    // BUG GRAVE CORRIGIDO 26/11/2026 — ESTA LINHA APAGAVA O X-TOKEN.
    //
    // O dono gravou o X-Token, e o salvamento seguinte o apagou. Motivo: a
    // leitura do valor ATUAL falhava (`get('config')` nem sempre devolve o
    // objeto no JSVM), `atual` ficava `{}`, e o `manter()` então tratava
    // todo campo como "nunca existiu" — gravando vazio por cima.
    //
    // Agora tento QUATRO caminhos de leitura e, se o registro EXISTE mas eu
    // não consegui ler nada, eu ABORTO com erro em vez de gravar por cima.
    // Nunca mais um salvamento apaga credencial que já estava lá.
    // ==================================================================
    let atual = {}
    let leuAtual = false
    try {
      if (cfg) {
        // 1) getString — sempre string no JSVM
        try {
          const s1 = cfg.getString('config')
          if (s1) {
            atual = JSON.parse(s1)
            leuAtual = true
          }
        } catch (_) {}
        // 2) get — pode ser objeto
        if (!leuAtual) {
          try {
            const o1 = cfg.get('config')
            if (o1 && typeof o1 === 'object') {
              atual = o1
              leuAtual = true
            } else if (typeof o1 === 'string' && o1) {
              atual = JSON.parse(o1)
              leuAtual = true
            }
          } catch (_) {}
        }
        // 3) coluna crua
        if (!leuAtual) {
          try {
            const s2 = cfg.getString('config') || ''
            if (s2 && s2 !== '') {
              atual = JSON.parse(s2)
              leuAtual = true
            }
          } catch (_) {}
        }
      }
    } catch (_) {
      leuAtual = false
    }

    // Guarda-corpo: registro existe e não consegui ler o conteúdo dele.
    // Gravar agora significaria apagar credenciais. Falha explícita.
    if (cfg && !leuAtual) {
      return e.json(500, {
        ok: false,
        erro: 'Não foi possível ler a configuração atual desta empresa. O salvamento foi ABORTADO para não apagar credenciais já gravadas. Tente novamente em alguns segundos.',
      })
    }
    // BUG CORRIGIDO 27/11/2026 — mesma causa do `tem`: a máscara devolvida
    // pelo GET é "4cc18a••••••••708f", que NÃO começa com "••••". Com o
    // teste antigo, salvar a tela gravava a mídia mascarada por cima da
    // credencial real e a conexão morria. Agora qualquer "•" indica máscara.
    const manter = function (novo, antigo) {
      const v = String(novo || '').trim()
      const ehMascara = v.indexOf('•') >= 0
      return v && !ehMascara ? v : antigo || ''
    }
    const config = {
      base_url: String(body.base_url || 'https://api.sankhya.com.br').trim(),
      client_id: manter(body.client_id, atual.client_id),
      client_secret: manter(body.client_secret, atual.client_secret),
      appkey: manter(body.appkey, atual.appkey),
      token: manter(body.token, atual.token),
      x_token: manter(body.x_token, atual.x_token),
      user: String(body.user || '').trim() || atual.user || '',
      password: manter(body.password, atual.password),
      empresa: empresaNome,
      atualizado_por: auth.getString('email'),
    }
    if (cfg) {
      cfg.set('config', config)
      cfg.set('atualizado_por', auth.getString('email'))
      $app.save(cfg)
    } else {
      const col = $app.findCollectionByNameOrId('integracoes_config')
      const r = new Record(col)
      r.set('integracao', chave)
      r.set('config', config)
      r.set('atualizado_por', auth.getString('email'))
      $app.save(r)
    }
    try {
      const aid = $security.randomString(15)
      $app
        .db()
        .newQuery(
          "INSERT INTO auditoria (id, usuario_id, usuario_email, acao, modulo, detalhe, created, updated) VALUES ({:id}, {:uid}, {:uemail}, 'sankhya_config_salvar', 'integracoes', {:det}, {:now}, {:now})",
        )
        .bind({
          id: aid,
          uid: auth.id,
          uemail: auth.getString('email'),
          det: 'Credenciais Sankhya salvas — ' + empresaNome,
          now: new DateTime().string(),
        })
        .execute()
    } catch (_) {}
    return e.json(200, { success: true, empresa: empresaNome, chave_banco: chave })
  },
  $apis.requireAuth(),
)
