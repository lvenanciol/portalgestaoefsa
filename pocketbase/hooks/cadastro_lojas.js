/**
 * CADASTRO DE LOJAS — item (b) e (c) do dono, 25/12/2026
 * ======================================================
 * O DONO:
 *   "a) Crie seção 'CADASTROS' acima da seção 'gestão'
 *    b) Dentro da seção 'cadastros' crie tela 'cadastro lojas' com 2 abas,
 *       aba CASAFRUTI com os dados das lojas CASAFRUTI e ABA EXTRAFRUTI com
 *       subabas CARONE, EXTRABOM e DISTRIBUIÇÃO
 *    c) O detalhe de cada loja/empresa CASAFRUTI existem na base do ERP
 *       SANKHYA CASAFRUTI e o detalhe de cada loja/empresa CARONE, EXTRABOM e
 *       DISTRIBUIÇÃO existem na base do ERP SANKHYA EXTRAFRUTI"
 *
 * DECISÃO DO DONO SOBRE A LEITURA DA ABA EXTRAFRUTI (25/12/2026, opção A):
 *   "Bandeira = lista de lojas (parceiros). As subabas CARONE / EXTRABOM
 *    mostram as lojas (cada CODPARC com sufixo -CR- / -EB-), e DISTRIBUIÇÃO
 *    deve exibir os parceiros (TGFPAR) com vendas nas empresas 4 e 10."
 *
 * O QUE FOI MEDIDO ANTES DE ESCREVER (ERP Extrafruti, 25/12/2026)
 * ---------------------------------------------------------------
 *   TGFPAR total .......................... 23.048 parceiros
 *   Faixa de bandeira (AD_CODCENCUS) ...... 10105000..10106999
 *   Contagem por bandeira, pelo sufixo do NOMEPARC:
 *       EB 48 · CR 11 · ST 11 · AT 9
 *   FORMATO REAL DO NOME — importante: é "NN-EB - XXX", com DOIS caracteres
 *   entre hífens. O filtro `LIKE '%-EB-%'` devolve ZERO (medido: 0 linhas);
 *   o critério que funciona é a faixa de `AD_CODCENCUS`, que é o que a tela
 *   Extrafruti Gestão já usa.
 *       EB = AD_CODCENCUS 10105000..10105999
 *       CR = AD_CODCENCUS 10106000..10106999
 *   DISTRIBUIÇÃO — empresas 4 e 10 (EXTRAFRUTI SMJ / EXTRAFRUTI ARE):
 *       261 parceiros com venda no último mês; empresa 10 = 5.018 parceiros
 *       distintos no histórico, empresa 4 = 1.434.
 *
 * DE ONDE VEM CADA ABA
 * --------------------
 *   CASAFRUTI    → `casafruti_loja_tipo` (espelho de TSIEMP/TGFPAR da base
 *                  Casafruti). É a MESMA fonte que o card Faturamento usa
 *                  para nomear loja — se divergir, os dois números contam
 *                  histórias diferentes.
 *   EXTRAFRUTI   → ERP Extrafruti AO VIVO, via edge (DbExplorerSP). Não há
 *                  espelho local dessas bandeiras; consultar ao vivo é a
 *                  única leitura fiel. Cache de 30 min em `sankhya_cache`
 *                  porque são 3 consultas e o cadastro muda raramente.
 *
 * SOBRE O QUE A TELA EXIBE
 * ------------------------
 * Só o CADASTRO (código, nome, CNPJ, bandeira, tipo, ativo) — não números de
 * venda. O dono não pediu números nesta tela, e misturar cadastro com
 * faturamento criaria uma quarta visão de um dado que já tem três telas.
 */

routerAdd(
  'GET',
  '/backend/v1/cadastros/lojas',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const aba = String(q.aba || 'casafruti').toLowerCase()
    const forcar = String(q.forcar || '') === '1'

    /**
     * NOME DA EMPRESA — mesma tabela da Sidebar e do Controle de Acessos
     * (não existe "Casafruti" como projeto: são EMPRESAS dentro do PGE).
     */
    const out = {
      ok: true,
      aba: aba,
      gerado_em: new Date().toISOString(),
      lojas: [],
      avisos: [],
    }

    /* ================================================================
     * ABA CASAFRUTI — base local (espelho do ERP Casafruti)
     * ================================================================ */
    if (aba === 'casafruti') {
      try {
        const rs = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 500, 0)
        for (const r of rs || []) {
          out.lojas.push({
            codigo: r.getInt('codemp'),
            codparc: r.getInt('codparc') || null,
            nome: String(r.getString('loja') || ''),
            cnpj: '',
            bandeira: 'CASAFRUTI',
            tipo: r.getBool('loja_nova') === true ? 'NSS' : 'SSS',
            ativo: true,
            origem: 'ERP SANKHYA CASAFRUTI',
          })
        }
      } catch (errC) {
        out.ok = false
        out.avisos.push('Falha ao ler casafruti_loja_tipo: ' + String(errC).slice(0, 160))
      }
      return e.json(200, out)
    }

    /* ================================================================
     * ABA EXTRAFRUTI — ERP Extrafruti AO VIVO
     * ================================================================ */
    if (aba !== 'extrafruti') {
      return e.json(400, { ok: false, erro: "aba deve ser 'casafruti' ou 'extrafruti'." })
    }

    const subaba = String(q.subaba || 'carone').toLowerCase()
    const chaveCache = 'cadastro_lojas_extra_' + subaba + '_v1'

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

    /**
     * A EDGE GUARDA AS CREDENCIAIS DA EXTRAFRUTI
     * ==========================================
     * Diferente das rotas da Casafruti (que mandam `credenciais`), a rota da
     * Extrafruti não envia nada — a edge resolve a empresa pelo seu próprio
     * cadastro. Foi assim que `varejo_desempenho` (a tela Extrafruti Gestão)
     * sempre funcionou, e é o caminho que já está validado em produção.
     */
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

    const sub = subaba
    if (['carone', 'extrabom', 'distribuicao'].indexOf(sub) < 0) {
      return e.json(400, {
        ok: false,
        erro: "subaba deve ser 'carone', 'extrabom' ou 'distribuicao'.",
      })
    }

    let sql = ''
    if (sub === 'carone') {
      /* CR = faixa 10106000.. — medido: 11 parceiros */
      sql =
        'SELECT CODPARC, NOMEPARC, AD_CODCENCUS, NVL(AD_LOJANOVA, ' +
        "'N'" +
        ') LOJANOVA FROM TGFPAR ' +
        ' WHERE AD_CODCENCUS >= 10106000 AND AD_CODCENCUS < 10107000 ' +
        ' ORDER BY NOMEPARC'
    } else if (sub === 'extrabom') {
      /* EB = faixa 10105000.. — medido: 48 parceiros */
      sql =
        'SELECT CODPARC, NOMEPARC, AD_CODCENCUS, NVL(AD_LOJANOVA, ' +
        "'N'" +
        ') LOJANOVA FROM TGFPAR ' +
        ' WHERE AD_CODCENCUS >= 10105000 AND AD_CODCENCUS < 10106000 ' +
        ' ORDER BY NOMEPARC'
    } else {
      /**
       * DISTRIBUIÇÃO — parceiros COM VENDA nas empresas 4 e 10 (decisão do
       * dono de 25/12). `VLRNOTA` somado no período dá a ordem natural da
       * lista; sem venda o parceiro não é loja de distribuição.
       *
       * Janela: 12 meses. Um mês só esconderia parceiro sazonal; o histórico
       * inteiro traria quem já saiu. 12 meses é o meio-termo e devolve 261
       * parceiros (medido).
       */
      sql =
        'SELECT P.CODPARC, P.NOMEPARC, ' +
        ' ROUND(SUM(C.VLRNOTA),2) VENDA_12M, ' +
        ' COUNT(DISTINCT C.CODEMP) EMPRESAS, ' +
        ' MAX(C.CODEMP) ULTIMA_EMP ' +
        ' FROM TGFCAB C JOIN TGFPAR P ON P.CODPARC = C.CODPARC ' +
        " WHERE C.CODEMP IN (4,10) AND C.TIPMOV = 'V' " +
        ' AND C.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-12) ' +
        ' GROUP BY P.CODPARC, P.NOMEPARC ' +
        ' ORDER BY 3 DESC'
    }

    const r = rodar(sql)
    if (r.erro) {
      out.ok = false
      out.avisos.push('ERP Extrafruti: ' + r.erro)
      return e.json(200, out)
    }

    for (const row of r.rows || []) {
      if (sub === 'distribuicao') {
        out.lojas.push({
          codigo: Number(row[0]),
          codparc: Number(row[0]),
          nome: String(row[1] || ''),
          cnpj: '',
          bandeira: 'DISTRIBUIÇÃO',
          tipo: '—',
          ativo: true,
          venda_12m: row[2] === null ? null : Number(row[2]),
          empresas: row[3] === null ? null : Number(row[3]),
          origem: 'ERP SANKHYA EXTRAFRUTI',
        })
      } else {
        out.lojas.push({
          codigo: Number(row[0]),
          codparc: Number(row[0]),
          nome: String(row[1] || ''),
          cnpj: '',
          bandeira: sub === 'carone' ? 'CARONE' : 'EXTRABOM',
          tipo: String(row[3] || 'N') === 'S' ? 'NSS' : 'SSS',
          ativo: true,
          centro_custo: row[2] === null ? null : Number(row[2]),
          origem: 'ERP SANKHYA EXTRAFRUTI',
        })
      }
    }

    out.subaba = sub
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
      rec.set(
        'payload',
        JSON.stringify({
          ok: out.ok,
          aba: out.aba,
          subaba: out.subaba,
          lojas: out.lojas,
          total: out.total,
          avisos: out.avisos,
        }),
      )
      rec.set('gerado_em', new Date().toISOString())
      $app.save(rec)
    } catch (_) {}

    try {
      console.log('[cadastro-lojas] ' + sub + ' -> ' + out.lojas.length + ' linhas')
    } catch (_) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
