/**
 * CADASTRO DE LOJAS — itens (a) e (b) de 25/12/2026
 * ==================================================
 * O DONO (segunda rodada nesta tela):
 *   "a) incluir/buscar no Sankhya: CNPJ, NOME FANTASIA e criar campo
 *       'abreviado' para definir manualmente nome abreviado da loja/empresa"
 *   "b) Remover da aba 'distribuição' lojas CARONE, EXTRABOM e CASAFRUTI
 *       mesmo que tenham venda nas empresas 4 ou 10"
 *
 * FONTES MEDIDAS NO ERP (25/12/2026)
 * ----------------------------------
 *   CNPJ ................ TGFPAR.CGC_CPF — existe nas DUAS bases
 *                         (`CGC` não existe em TGFPAR: ORA-00904; o campo é
 *                          CGC_CPF. Em TSIEMP o campo é `CGC`.)
 *   NOME FANTASIA ....... TGFPAR.AD_NOMEPARCSMJ — SÓ na base Extrafruti.
 *                         Na Casafruti a coluna não existe (medido em
 *                         ALL_TAB_COLUMNS).
 *   Cadastro Casafruti .. TSIEMP.CODEMP / RAZAOABREV / CGC + TGFPAR.NOMEPARC
 *                         (o NOMEPARC traz o código na frente:
 *                          "001 - MARIZ E BARROS - CASAFRUTI DAS AMERICAS S/A")
 *
 * NOME ABREVIADO — POR QUE É COLECAO PROPRIA
 * ------------------------------------------
 * Vale para as duas empresas e as quatro bandeiras. `casafruti_loja_tipo` só
 * cobre a Casafruti. Chave (empresa, bandeira, codigo) porque o mesmo CODPARC
 * aparece em bandeiras diferentes (62 = 04-CR - ITP) e abreviar numa não pode
 * renomear a outra.
 *
 * DISTRIBUIÇÃO SEM AS BANDEIRAS — item (b)
 * ----------------------------------------
 * A regra anterior (v1) listava todo parceiro com venda em CODEMP 4 ou 10.
 * O dono viu que isso trazia de volta as próprias lojas Carone/Extrabom (que
 * VENDEM para a distribuição, portanto aparecem em TGFCAB) e até CASAFRUTI.
 * Agora as três faixas saem:
 *   CR = AD_CODCENCUS 10106000..10106999
 *   EB = AD_CODCENCUS 10105000..10105999
 *   CASAFRUTI = NOMEPARC contendo 'CASAFRUTI'
 *
 * ROTAS
 *   GET  /backend/v1/cadastros/lojas?aba=&subaba=&forcar=1
 *   POST /backend/v1/cadastros/loja-abreviado   { empresa, bandeira, codigo, abreviado }
 *        → grava o apelido; só admin/superuser (regra do projeto: escrita
 *          restrita a admin, com autor no registro)
 */

routerAdd(
  'GET',
  '/backend/v1/cadastros/lojas',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const aba = String(q.aba || 'casafruti').toLowerCase()
    const forcar = String(q.forcar || '') === '1'

    const out = {
      ok: true,
      aba: aba,
      gerado_em: new Date().toISOString(),
      lojas: [],
      avisos: [],
    }

    /**
     * ABREVIADOS — lidos UMA vez e aplicados nas duas abas.
     * O apelido é do PGE; se não existir, `abreviado` vem vazio e a tela
     * mostra o nome do ERP.
     */
    const abreviados = {}
    try {
      const rsA = $app.findRecordsByFilter('loja_abreviado', "empresa = '" + aba + "'", '', 2000, 0)
      for (const rA of rsA || []) {
        const k = String(rA.getString('bandeira')) + '|' + String(rA.getInt('codigo'))
        abreviados[k] = String(rA.getString('abreviado') || '')
      }
    } catch (_eA) {
      try {
        console.log('[cadastro-lojas] abreviados falhou: ' + String(_eA).slice(0, 130))
      } catch (_) {}
    }
    const apelido = function (bandeira, codigo) {
      return abreviados[String(bandeira) + '|' + String(codigo)] || ''
    }

    /* ================================================================
     * ABA CASAFRUTI — ERP Sankhya Casafruti (credenciais no corpo)
     * ================================================================ */
    if (aba === 'casafruti') {
      const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
      const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
      let cred = null
      try {
        const cfg = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfg) {
          let cc = {}
          try {
            cc = JSON.parse(cfg.getString('config') || '{}')
          } catch (_) {}
          const limpo = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          cred = {
            base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}

      if (edgeUrl && edgeSecret && cred && cred.x_token) {
        try {
          const res = $http.send({
            url: edgeUrl,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: cred,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: {
                    sql:
                      'SELECT E.CODEMP, E.RAZAOABREV, E.CGC, ' +
                      ' (SELECT MAX(P.NOMEPARC) FROM TGFPAR P WHERE P.CODPARC = E.CODPARC) NOMEPARC, ' +
                      ' (SELECT MAX(P.CGC_CPF) FROM TGFPAR P WHERE P.CODPARC = E.CODPARC) CGC_CPF ' +
                      'FROM TSIEMP E WHERE E.CODEMP BETWEEN 1 AND 99 ORDER BY E.CODEMP',
                  },
                },
              },
            }),
            timeout: 150,
          })
          const d = res.json || {}
          const rb = (d.data && d.data.responseBody) || {}
          if (res.statusCode === 200 && rb.rows) {
            for (const row of rb.rows) {
              const ce = Number(row[0])
              const nomeAbrev = String(row[1] || '')
              const cnpjEmp = String(row[2] || '')
              const cnpjPar = String(row[4] || '')
              out.lojas.push({
                codigo: ce,
                codparc: null,
                nome: nomeAbrev,
                nome_sankhya: String(row[3] || ''),
                cnpj: cnpjEmp || cnpjPar,
                nome_fantasia: '',
                abreviado: apelido('CASAFRUTI', ce),
                bandeira: 'CASAFRUTI',
                tipo: '',
                ativo: true,
                origem: 'ERP SANKHYA CASAFRUTI',
              })
            }
          } else {
            out.avisos.push(
              'ERP Casafruti: ' +
                String((d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows'),
            )
          }
        } catch (errC) {
          out.avisos.push('Falha ao consultar o ERP Casafruti: ' + String(errC).slice(0, 160))
        }
      } else {
        out.avisos.push('Conector Sankhya Casafruti não configurado (x_token ausente).')
      }

      /**
       * TIPO NSS/SSS e NOME CURTO vêm da base local, que já é o espelho usado
       * pelo card Faturamento. Sem este cruzamento o nome sairia do ERP e
       * poderia divergir do que a tela de faturamento mostra.
       */
      try {
        const rsL = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 500, 0)
        const porCod = {}
        for (const rL of rsL || []) porCod[String(rL.getInt('codemp'))] = rL
        for (const l of out.lojas) {
          const rl = porCod[String(l.codigo)]
          if (!rl) continue
          const nomeLocal = String(rl.getString('loja') || '')
          if (nomeLocal) l.nome = nomeLocal
          l.tipo = rl.getBool('loja_nova') === true ? 'NSS' : 'SSS'
          l.codparc = rl.getInt('codparc') || null
        }
      } catch (_eL) {
        try {
          console.log('[cadastro-lojas] loja_tipo falhou: ' + String(_eL).slice(0, 130))
        } catch (_) {}
      }

      out.total = out.lojas.length
      if (!out.lojas.length) out.ok = false
      return e.json(200, out)
    }

    /* ================================================================
     * ABA EXTRAFRUTI — ERP Sankhya Extrafruti (credenciais na edge)
     * ================================================================ */
    if (aba !== 'extrafruti') {
      return e.json(400, { ok: false, erro: "aba deve ser 'casafruti' ou 'extrafruti'." })
    }

    const subaba = String(q.subaba || 'carone').toLowerCase()
    if (['carone', 'extrabom', 'distribuicao'].indexOf(subaba) < 0) {
      return e.json(400, {
        ok: false,
        erro: "subaba deve ser 'carone', 'extrabom' ou 'distribuicao'.",
      })
    }

    /**
     * A CHAVE DO CACHE CARREGA A VERSÃO: v1 → v2 porque o payload mudou
     * (CNPJ, fantasia, abreviado e o recorte da distribuição). Sem subir, a
     * tela serviria a lista antiga por 30 min.
     */
    const chaveCache = 'cadastro_lojas_extra_v2_' + subaba

    if (!forcar) {
      try {
        const rc = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
        if (rc) {
          let idade = NaN
          try {
            const b = String(rc.getString('gerado_em') || '').replace(' ', 'T')
            const ms = new Date(b).getTime()
            if (!isNaN(ms)) idade = (Date.now() - ms) / 60000
          } catch (_) {}
          if (!isNaN(idade) && idade < 30) {
            const p = JSON.parse(String(rc.getString('payload') || '{}'))
            /* REAPLICA os apelidos: o cache guarda a lista, mas o abreviado
               muda quando o dono digita — e ele não pode esperar 30 min. */
            for (const l of p.lojas || []) l.abreviado = apelido(l.bandeira, l.codigo)
            p.cache = { hit: true, idade_min: Math.round(idade) }
            return e.json(200, p)
          }
        }
      } catch (_) {}
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, {
        ok: false,
        erro: 'Proxy Sankhya não configurado (PGE_EDGE_URL / PGE_PROXY_SECRET).',
      })
    }

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 150,
        })
        if (res.statusCode !== 200) {
          return {
            erro: 'edge HTTP ' + res.statusCode + ' ' + String(res.body || '').slice(0, 160),
          }
        }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'resposta sem rows' }
        }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 200) }
      }
    }

    /**
     * CAMPOS PADRÃO DAS BANDEIRAS — CNPJ e NOME FANTASIA vêm do ERP.
     * `AD_NOMEPARCSMJ` só existe na base Extrafruti (medido).
     */
    const selBand =
      'SELECT P.CODPARC, P.NOMEPARC, P.CGC_CPF, ' +
      " NVL(P.AD_NOMEPARCSMJ, '') FANTASIA, " +
      ' P.AD_CODCENCUS, ' +
      " NVL(P.AD_LOJANOVA, 'N') LOJANOVA "

    /**
     * O QUE SAI DA DISTRIBUIÇÃO — item (b) do dono: "Remover da aba
     * 'distribuição' lojas CARONE, EXTRABOM e CASAFRUTI mesmo que tenham
     * venda nas empresas 4 ou 10".
     */
    const FORA_DISTRIB =
      ' AND (P.AD_CODCENCUS IS NULL OR P.AD_CODCENCUS < 10105000 OR P.AD_CODCENCUS >= 10107000) ' +
      " AND P.NOMEPARC NOT LIKE '%CASAFRUTI%' "

    let sql = ''
    if (subaba === 'carone') {
      sql =
        selBand +
        'FROM TGFPAR P WHERE P.AD_CODCENCUS >= 10106000 AND P.AD_CODCENCUS < 10107000 ORDER BY P.NOMEPARC'
    } else if (subaba === 'extrabom') {
      sql =
        selBand +
        'FROM TGFPAR P WHERE P.AD_CODCENCUS >= 10105000 AND P.AD_CODCENCUS < 10106000 ORDER BY P.NOMEPARC'
    } else {
      sql =
        'SELECT P.CODPARC, P.NOMEPARC, P.CGC_CPF, ' +
        " NVL(P.AD_NOMEPARCSMJ, '') FANTASIA, " +
        ' ROUND(SUM(C.VLRNOTA),2) VENDA_12M, ' +
        ' COUNT(DISTINCT C.CODEMP) EMPRESAS ' +
        'FROM TGFCAB C JOIN TGFPAR P ON P.CODPARC = C.CODPARC ' +
        "WHERE C.CODEMP IN (4,10) AND C.TIPMOV = 'V' " +
        'AND C.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-12) ' +
        FORA_DISTRIB +
        'GROUP BY P.CODPARC, P.NOMEPARC, P.CGC_CPF, P.AD_NOMEPARCSMJ ' +
        'ORDER BY 5 DESC'
    }

    const r = rodar(sql)
    if (r.erro) {
      out.ok = false
      out.avisos.push('ERP Extrafruti: ' + r.erro)
      return e.json(200, out)
    }

    for (const row of r.rows || []) {
      const cod = Number(row[0])
      const nome = String(row[1] || '')
      const cnpj = String(row[2] || '')
      const fant = String(row[3] || '')
      if (subaba === 'distribuicao') {
        out.lojas.push({
          codigo: cod,
          codparc: cod,
          nome: nome,
          nome_sankhya: nome,
          cnpj: cnpj,
          nome_fantasia: fant,
          abreviado: apelido('DISTRIBUIÇÃO', cod),
          bandeira: 'DISTRIBUIÇÃO',
          tipo: '',
          ativo: true,
          venda_12m: row[4] === null ? null : Number(row[4]),
          empresas: row[5] === null ? null : Number(row[5]),
          origem: 'ERP SANKHYA EXTRAFRUTI',
        })
      } else {
        const band = subaba === 'carone' ? 'CARONE' : 'EXTRABOM'
        out.lojas.push({
          codigo: cod,
          codparc: cod,
          nome: nome,
          nome_sankhya: nome,
          cnpj: cnpj,
          nome_fantasia: fant,
          abreviado: apelido(band, cod),
          bandeira: band,
          tipo: String(row[5] || 'N') === 'S' ? 'NSS' : 'SSS',
          ativo: true,
          centro_custo: row[4] === null ? null : Number(row[4]),
          origem: 'ERP SANKHYA EXTRAFRUTI',
        })
      }
    }

    out.subaba = subaba
    out.total = out.lojas.length
    out.cache = { hit: false }

    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
      } catch (_) {}
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', chaveCache)
      }
      /* o abreviado NÃO vai para o cache: ele é aplicado na leitura, para o
         apelido recém-gravado valer na hora */
      const semApelido = (out.lojas || []).map(function (l) {
        return Object.assign({}, l, { abreviado: '' })
      })
      rec.set(
        'payload',
        JSON.stringify({
          ok: out.ok,
          aba: out.aba,
          subaba: out.subaba,
          lojas: semApelido,
          total: out.total,
          avisos: out.avisos,
        }),
      )
      rec.set('gerado_em', new Date().toISOString())
      $app.save(rec)
    } catch (_) {}

    try {
      console.log('[cadastro-lojas] ' + subaba + ' -> ' + out.lojas.length + ' linhas')
    } catch (_) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)

/**
 * GRAVA O NOME ABREVIADO — item (a) do dono.
 * Escrita restrita a admin/superuser (regra do projeto). Guarda o nome do
 * ERP junto, para a tela poder mostrar de onde veio, e o autor.
 */
routerAdd(
  'POST',
  '/backend/v1/cadastros/loja-abreviado',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    /**
     * ADMIN — mesma régua de `botoes_salvar.js` (o padrão já provado neste
     * projeto): busca o GRUPO do usuário e compara o nome. `grupo_id` não é
     * expandido em `@request.auth`, então o id literal não serve de teste.
     */
    let ehAdmin = false
    try {
      const g = $app.findRecordById('grupos_permissao', auth.getString('grupo_id'))
      ehAdmin = g.getString('nome') === 'Admin'
    } catch (_) {}
    if (!ehAdmin && !e.hasSuperuserAuth()) {
      throw new ForbiddenError('Somente administradores podem definir o nome abreviado.')
    }

    const body = e.requestInfo().body || {}
    const empresa = String(body.empresa || '')
      .trim()
      .toLowerCase()
    const bandeira = String(body.bandeira || '')
      .trim()
      .toUpperCase()
    const codigo = parseInt(String(body.codigo || ''), 10)
    const abreviado = String(body.abreviado || '').trim()
    const nomeSankhya = String(body.nome_sankhya || '').slice(0, 200)

    if (['casafruti', 'extrafruti'].indexOf(empresa) < 0) {
      return e.json(400, { ok: false, erro: "empresa deve ser 'casafruti' ou 'extrafruti'." })
    }
    if (['CASAFRUTI', 'CARONE', 'EXTRABOM', 'DISTRIBUIÇÃO'].indexOf(bandeira) < 0) {
      return e.json(400, { ok: false, erro: 'bandeira inválida.' })
    }
    if (isNaN(codigo)) return e.json(400, { ok: false, erro: 'Informe o código.' })
    if (!abreviado) return e.json(400, { ok: false, erro: 'Informe o nome abreviado.' })
    if (abreviado.length > 40) {
      return e.json(400, { ok: false, erro: 'O nome abreviado aceita no máximo 40 caracteres.' })
    }

    let reg = null
    try {
      reg = $app.findFirstRecordByFilter(
        'loja_abreviado',
        'empresa = {:e} && bandeira = {:b} && codigo = {:c}',
        { e: empresa, b: bandeira, c: codigo },
      )
    } catch (_) {}
    const col = $app.findCollectionByNameOrId('loja_abreviado')
    const alvo = reg || new Record(col)
    alvo.set('empresa', empresa)
    alvo.set('bandeira', bandeira)
    alvo.set('codigo', codigo)
    alvo.set('nome_sankhya', nomeSankhya)
    alvo.set('abreviado', abreviado)
    alvo.set('atualizado_por', String(auth.getString('email') || auth.id))
    $app.save(alvo)

    return e.json(200, {
      ok: true,
      id: alvo.id,
      empresa: empresa,
      bandeira: bandeira,
      codigo: codigo,
      abreviado: abreviado,
    })
  },
  $apis.requireAuth(),
)
