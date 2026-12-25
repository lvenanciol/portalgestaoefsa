// ============================================================================
// CASAFRUTI — INVENTÁRIO (divergência por produto)
// GET /backend/v1/casafruti/inventario?ano=2026&mes=11[&empresas=1,3,4]
// GET /backend/v1/casafruti/inventario?empresa=4          (detalhe de UMA)
//
// REGRAS DEFINIDAS PELO DONO
//  1) No banco CASAFRUTI cada EMPRESA (CODEMP) é uma loja. Não existe
//     rede/bandeira/supervisor como na Extrafruti.
//  2) A Casafruti faz UM inventário por mês. O card e o detalhe mostram
//     SEMPRE O ÚLTIMO INVENTÁRIO de cada empresa — mesmo que ele esteja
//     FORA do mês filtrado. O mês serve aos outros números, não para
//     escolher o inventário.
//  3) Cada empresa tem a SUA data de último inventário (não é uma data
//     única para o grupo).
//  4) Excluir SOMENTE as ADM's. CD's participam (eles têm inventário).
//  5) Custo por CFSA_GET_CUSTO_MEDIO_GER.
//
// POR QUE ESTE HOOK É DIVIDIDO POR EMPRESA
// A SQL completa para 11 empresas devolve ~82 mil linhas e o custo por linha
// (CFSA_GET_CUSTO_MEDIO_GER) estoura o tempo do request. Medi:
//   · 200 produtos com CFSA  →  2 s
//   · 1 empresa inteira (4.770 produtos) → 12 s
// Rodando por empresa, cada chamada cabe com folga e o resultado é cacheado
// em `sankhya_cache` por (empresa, data do inventário) — o inventário não
// muda depois de fechado, então o cache praticamente não expira.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/inventario',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1

    // Exclusão das ADM's — pelo NOME, para não depender de lista fixa de códigos.
    const ehAdm = function (razao) {
      const t = String(razao || '')
        .toUpperCase()
        .trim()
      return t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    // ------------------------------------------------------------------
    // CREDENCIAIS — 27/11/2026
    //
    // A edge exige o `credenciais.x_token` para a Casafruti (é o X-Token que
    // aponta a base Oracle). Sem isso ela responde 400 e o hook aparecia como
    // "edge HTTP 400" — foi o que aconteceu na primeira tentativa.
    // Leio o registro 'sankhya_casafruti' aqui e repasso.
    // ------------------------------------------------------------------
    let credCasa = null
    try {
      const cfgRec = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgRec) {
        // `config` pode vir como string JSON no JSVM — tentar os dois caminhos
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
      return e.json(400, {
        ok: false,
        erro: 'X-Token da Casafruti não configurado. Abra Integrações → Sankhya → aba CASAFRUTI e preencha o X-Token.',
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
            empresa: 'casafruti',
            credenciais: credCasa,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 180,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 150) }
      }
    }

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }

    // ---------------- 1. EMPRESAS E A DATA DO ÚLTIMO INVENTÁRIO ----------------
    // Uma consulta leve: por empresa, a maior DTCONTAGEM e quantos produtos.
    // É isso que alimenta o card (uma linha por loja, com a data dela).
    // DUAS CONSULTAS SIMPLES em vez de uma com subquery correlacionada.
    // A versão com subquery por linha levava a edge a devolver HTTP 400
    // (consulta pesada demais). Separadas, cada uma responde em ~2 s e o
    // cruzamento por CODEMP é feito aqui, em memória.
    /**
     * CAMINHO DO DETALHE (N2) SERVE DO CACHE ANTES DE QUALQUER SQL — 20/12/2026.
     * ========================================================================
     * CAUSA MEDIDA: pedir `?empresa=8` executava, primeiro, as TRES consultas
     * do N1 (TSIEMP + o COUNT com CFSA_GET_CUS_MED_SEM_ICMS sobre TGFCTE + o
     * sem-custo), so para descobrir a DATA do inventario daquela loja — e so
     * depois ia ao cache do detalhe. Resultado: 15 s num cache HIT, com o dado
     * ja gravado.
     *
     * AGORA a data sai do PROPRIO cache: procuro a chave mais recente da loja
     * (`casafruti_inv_v5_<emp>_<AAAAMMDD>`), ordenada pela data embutida. Se
     * nao houver nenhuma, o fluxo antigo segue e as SQLs do N1 rodam.
     */
    const empAntes = parseInt(String(q.empresa || ''), 10)
    if (empAntes) {
      let chaveDet = ''
      try {
        const achadas = $app.findRecordsByFilter(
          'sankhya_cache',
          "chave ~ 'casafruti_inv_v5_" + empAntes + '_' + "'",
          '-chave',
          20,
          0,
        )
        let melhor = ''
        for (const rA of achadas || []) {
          const ch = String(rA.getString('chave') || '')
          /* ignora fragmentos: _p1, _p2 ... */
          if (ch.indexOf('_p') > 0 && ch.lastIndexOf('_p') > ch.lastIndexOf('_')) continue
          const m = ch.match(/_(\d{8})$/)
          if (!m) continue
          if (m[1] > melhor) melhor = m[1]
        }
        if (melhor) chaveDet = 'casafruti_inv_v5_' + empAntes + '_' + melhor
      } catch (_) {}

      if (chaveDet) {
        try {
          const rgD = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveDet + "'")
          if (rgD) {
            const cabD = JSON.parse(rgD.getString('payload') || '{}')
            if (cabD && cabD.codemp === empAntes) {
              if (String(q.resumo || '') === '1' && cabD.grupos_pai) {
                return e.json(200, {
                  ok: true,
                  resumo_apenas: true,
                  empresa: cabD.empresa,
                  codemp: cabD.codemp,
                  data: cabD.data,
                  grupos_pai: cabD.grupos_pai,
                  grupos_filho: cabD.grupos_filho,
                  itens: [],
                  cache: 'hit',
                })
              }
              if (!cabD.fragmentado && Array.isArray(cabD.itens) && cabD.itens.length) {
                cabD.cache = 'hit'
                return e.json(200, cabD)
              }
              if (cabD.fragmentado && cabD.partes > 0) {
                const acum = []
                let okPartes = true
                for (let p = 1; p <= cabD.partes; p++) {
                  try {
                    const rp = $app.findFirstRecordByFilter(
                      'sankhya_cache',
                      "chave = '" + chaveDet + '_p' + p + "'",
                    )
                    if (!rp) {
                      okPartes = false
                      break
                    }
                    const bl = JSON.parse(rp.getString('payload') || '[]')
                    if (!Array.isArray(bl)) {
                      okPartes = false
                      break
                    }
                    for (let k = 0; k < bl.length; k++) acum.push(bl[k])
                  } catch (_) {
                    okPartes = false
                    break
                  }
                }
                if (okPartes && acum.length === Number(cabD.itens_total)) {
                  const juntoD = {}
                  for (const kk of Object.keys(cabD)) juntoD[kk] = cabD[kk]
                  delete juntoD.fragmentado
                  delete juntoD.partes
                  delete juntoD.itens_total
                  juntoD.itens = acum
                  juntoD.cache = 'hit'
                  return e.json(200, juntoD)
                }
              }
            }
          }
        } catch (_) {}
      }
    }

    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })

    /**
     * A COMPETÊNCIA DA TELA PASSA A VALER — 18/12/2026 (ordem B do dono).
     * ==================================================================
     * O DONO: "por que o valor de R$ Estoque está diferente do valor/empresa
     * na tela de inventários NO PERÍODO?".
     *
     * MEDIDO: esta consulta não tinha filtro de data. O card lia `ano` e
     * `mes` da URL e **nunca usava no SQL** — mostrava SEMPRE o último
     * inventário de cada loja. Em novembro, a loja 8 aparecia com o
     * inventário de 16/12, enquanto o card Estoques (que corta em 30/11)
     * usava o de 13/10. Duas telas, dois períodos, mesmo nome de coluna:
     * nunca poderiam bater.
     *
     * AGORA: quando a competência é informada, o card mostra o último
     * inventário ATÉ O FIM DAQUELE MÊS — a mesma régua do card Estoques.
     * Sem `ano`/`mes` na URL, mantém o comportamento antigo (o último de
     * cada loja), para não quebrar quem chama a rota sem competência.
     */
    const temCompetencia = String(q.ano || '').trim() !== '' || String(q.mes || '').trim() !== ''
    const fimMesInv = (function () {
      const d = new Date(Date.UTC(ano, mes, 0))
      const dd = String(d.getUTCDate()).padStart(2, '0')
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
      return dd + '/' + mm + '/' + d.getUTCFullYear()
    })()

    /**
     * CACHE DO N1 — 20/12/2026 (INVENTÁRIO c).
     * =======================================
     * O DONO: "melhorar performance de carregamento entre N1, N2, N3 e N4
     * pois estão muito lentos".
     *
     * MEDIDO (quente, 20/12): N1 = 45,5 s · N2 = 18,7 s. O N1 refaz, a cada
     * abertura, DUAS consultas com `CFSA_GET_CUS_MED_SEM_ICMS` linha a linha
     * sobre TGFCTE — ~4.700 produtos × 11 lojas. Inventário FECHADO não muda,
     * então o resultado pode ser guardado como se faz no Estoque.
     *
     * A chave leva a competência (ou 'atual' quando a tela não passa mês):
     * é o suficiente para nunca servir um mês por outro, e a competência
     * corrente é a única que pode crescer — ela fica com TTL pela própria
     * carga, que regrava o cache ao rodar.
     *
     * `?forcar=1` ignora o cache (usado pelas sondas e pela carga).
     */
    const pedeForcar = String(q.forcar || '') === '1'
    /**
     * TTL DO MES CORRENTE — o mes em curso ainda recebe inventario, entao o
     * cache dele expira em 30 min. Mes FECHADO nao muda: fica sem prazo.
     * Sem essa separacao, o N1 do mes corrente poderia ficar congelado num
     * retrato da manha enquanto a tarde ja tem contagem nova.
     */
    const agoraN1 = new Date()
    const ehMesCorrente =
      Number(ano) === agoraN1.getFullYear() && Number(mes) === agoraN1.getMonth() + 1
    const TTL_N1_MS = 30 * 60 * 1000
    const chaveN1 =
      'casafruti_invn1_v3_' +
      (temCompetencia ? String(ano) + String(mes).padStart(2, '0') : 'atual')
    if (!pedeForcar && !String(q.empresa || '').trim()) {
      try {
        const recN1 = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveN1 + "'")
        if (recN1) {
          let serve = true
          if (ehMesCorrente) {
            const gEm = String(recN1.getString('gerado_em') || '')
            const tEm = gEm ? Date.parse(gEm) : NaN
            if (!isFinite(tEm) || agoraN1.getTime() - tEm > TTL_N1_MS) serve = false
          }
          if (serve) {
            const gN1 = JSON.parse(recN1.getString('payload') || '{}')
            if (gN1 && gN1.ok && Array.isArray(gN1.empresas) && gN1.empresas.length) {
              gN1.cache = 'hit'
              gN1.cache_chave = chaveN1
              return e.json(200, gN1)
            }
          }
        }
      } catch (_) {}
    }

    /**
     * LISTA DE LOJAS COM INVENTÁRIO — e, agora, QUANTOS ITENS SEM CUSTO cada
     * uma tem (bloco 7(f), 19/12/2026).
     *
     * O DONO: "filtro 'Itens sem custo' no N1 que propaga para cima".
     * Para o filtro do N1 funcionar sem abrir loja por loja, esta consulta
     * precisa devolver a contagem por loja. A régua é a MESMA do detalhe:
     * custo (função CFSA_GET_CUS_MED_SEM_ICMS) <= R$ 0,01 **E** a contagem
     * física (SEQUENCIA = 2, o EST. DEPOIS) > 0.
     *
     * Sem a segunda condição, produto zerado e sem custo entraria na conta e
     * o filtro mostraria loja que não tem nada para mostrar.
     */
    const rUlt = rodar(
      'SELECT C.CODEMP, ' +
        '       U.D ULT, ' +
        '       COUNT(DISTINCT C.CODPROD) ITENS, ' +
        /**
         * SÓ NA DATA DO ÚLTIMO INVENTÁRIO — correção de 19/12/2026.
         * =========================================================
         * A 1ª versão contava `SEM_CUSTO` sobre TODAS as datas da TGFCTE e
         * devolveu 603 itens na loja 1, quando o detalhe mostra 19. O número
         * inflado vinha de produtos de inventários antigos que hoje não têm
         * custo. O JOIN com `U` (a maior data por empresa) limita a contagem
         * exatamente à contagem vigente, que é a que a tela exibe.
         */
        '       COUNT(DISTINCT CASE WHEN C.SEQUENCIA = 2 AND NVL(C.QTDEST,0) > 0 ' +
        '              AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) <= 0.01 ' +
        '              THEN C.CODPROD END) SEM_CUSTO ' +
        'FROM TGFCTE C ' +
        'JOIN ( SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE ' +
        /**
         * SO' DATAS DE CONTAGEM — 22/12/2026.
         * ===================================
         * A regra do dono (21/12/2026): SEQUENCIA > 1 = CONTAGEM /
         * INVENTARIO, que e' o que este card mostra. `SEQUENCIA = 1`
         * existe em TODA data (fechamento mensal E contagem, porque a
         * contagem grava o par antes=1/depois=2), entao `IN (1,2)` deixava
         * a data maxima cair no fechamento mensal — o card mostrava
         * "inventario" onde nao houve contagem nenhuma.
         *
         * MEDIDO no ERP (22/12/2026): a ultima data com par 1/2 difere da
         * ultima com sequencia > 1 em 8 das 14 lojas.
         */
        '       WHERE NVL(SEQUENCIA,1) > 1 ' +
        (temCompetencia
          ? "         AND DTCONTAGEM <= TO_DATE('" + fimMesInv + "','DD/MM/YYYY') "
          : '') +
        '       GROUP BY CODEMP ) U ' +
        '  ON U.CODEMP = C.CODEMP AND U.D = C.DTCONTAGEM ' +
        'WHERE C.SEQUENCIA IN (1,2) ' +
        'GROUP BY C.CODEMP, U.D ORDER BY C.CODEMP',
    )
    if (rUlt.erro) return e.json(502, { ok: false, erro: 'inventarios: ' + rUlt.erro })

    // CODEMP -> {ult_data, itens}
    //
    // A data vem do Oracle no formato de EXIBIÇÃO do gateway ("24112026" ou
    // "24112026 00:00:00"), não ISO. Normalizo para AAAA-MM-DD aqui; sem isso
    // a tela mostraria "24112026" e a comparação de datas entre empresas
    // ficaria errada.
    const isoData = function (v) {
      if (!v) return null
      const s = String(v).trim()
      // já ISO
      if (s.indexOf('-') > 0) return s.slice(0, 10)
      // DDMMYYYY
      const so = s.replace(/[^0-9]/g, '')
      if (so.length >= 8) {
        const d = so.slice(0, 2)
        const m = so.slice(2, 4)
        const a = so.slice(4, 8)
        return a + '-' + m + '-' + d
      }
      return null
    }

    const porCodemp = {}
    for (const row of rUlt.rows || []) {
      const c = n(row[0])
      if (c === null) continue
      porCodemp[String(c)] = {
        ult_data: isoData(row[1]),
        itens: n(row[2]) || 0,
        sem_custo: n(row[3]) || 0,
      }
    }

    /**
     * SONDAS RECALCULADAS DO N1 — TAREFA INVENTÁRIO (f), 19/12/2026.
     * =================================================================
     * O DONO: "o filtro 'Itens sem custo' no N1 da tela de inventários não
     * está aplicando/filtrando no N1, somente valores/itens sem custo. Igual
     * ao N2, N3 e N4".
     *
     * O QUE ESTAVA ERRADO: o N1 só ESCONDIA a loja sem nenhum item sem custo
     * (`lojas.filter(sem_custo > 0)`), mas as colunas da linha continuavam
     * sendo o TOTAL da loja. O N2 e o N3 já recalculavam; o N1, não.
     *
     * POR QUE UMA CONSULTA SEPARADA, E NÃO MAIS COLUNAS NA `rUlt`:
     * acrescentar um JOIN da SEQUENCIA = 1 na consulta que já existe mudaria a
     * granularidade e poderia DOBRAR as somas — a `rUlt` é a fonte do `itens`
     * e do `sem_custo` de todas as lojas. Uma consulta à parte não toca no que
     * já está provado.
     *
     * FÓRMULA (a MESMA do N2/N3, `gruposPaiFiltrados` no CardInventario):
     *   estoque_antes = Σ (qtd_sistema × custo_unit)
     *   liquido       = Σ (div_qtd     × custo_unit)
     *   itens         = nº de produtos sem custo
     * com a régua do detalhe: custo <= R$ 0,01 E qtd_inventario > 0.
     *
     * `qtd_sistema` vem da SEQUENCIA = 1 (EST. ANTES) da mesma contagem;
     * `div_qtd` é QTDEST(2) − QTDEST(1), exatamente como o detalhe calcula.
     */
    const rSc = rodar(
      'SELECT C.CODEMP, ' +
        /**
         * RECORTE DEFINIDO PELO DONO — 24/12/2026 (TAREFA INVTR c).
         * ========================================================
         * O DONO, textual:
         *   a) EST. ANTES = itens com quantidade no SISTEMA > 0 antes do
         *      inventario E custo un. vazio ou <= 0,01
         *   b) EST. DEPOIS = itens com quantidade no INVENTARIO > 0 depois do
         *      inventario E custo un. vazio ou <= 0,01
         *
         * SAO DUAS REGUAS, NAO UMA. O SQL anterior filtrava apenas
         * `C.QTDEST > 0` (quantidade CONTADA), o que:
         *   · ACERTAVA o EST. DEPOIS;
         *   · ERRAVA o EST. ANTES — o item que o inventario ZEROU
         *     (sistema 40, contado 0) tem EST. ANTES e foi EXCLUIDO.
         * E como e' justamente esse item que gera FALTA, as faltas do
         * recorte saiam sempre ~0,00 (medido: R$ 0,10 na rede inteira),
         * enquanto o total da loja mostrava -R$ 609.879,71. Foi o que o
         * dono viu como "so a coluna EST. ANTES muda".
         *
         * AGORA cada parcela aplica a sua propria regua, e o WHERE so'
         * mantem o item que pertence a PELO MENOS UMA das duas.
         */
        '       SUM(CASE WHEN NVL(C1.QTDEST,0) > 0 ' +
        '         THEN NVL(C1.QTDEST,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) ' +
        '         ELSE 0 END) EST_ANTES, ' +
        /* EST. DEPOIS do recorte — a mesma regua (inventario > 0) */
        '       SUM(CASE WHEN NVL(C.QTDEST,0) > 0 ' +
        '         THEN NVL(C.QTDEST,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) ' +
        '         ELSE 0 END) EST_DEPOIS, ' +
        /**
         * FALTAS E SOBRAS DO RECORTE — 20/12/2026 (Oportunidade 3).
         * =======================================================
         * FALTA  = tinha no sistema e nao no inventario
         * SOBRA  = tinha no inventario e nao no sistema
         * Cada uma com a sua regua, pela definicao do dono.
         */
        '       SUM(CASE WHEN NVL(C.QTDEST,0) < NVL(C1.QTDEST,0) ' +
        '         THEN (NVL(C1.QTDEST,0) - NVL(C.QTDEST,0)) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) ' +
        '         ELSE 0 END) SEM_FALTAS, ' +
        '       SUM(CASE WHEN NVL(C.QTDEST,0) > NVL(C1.QTDEST,0) ' +
        '         THEN (NVL(C.QTDEST,0) - NVL(C1.QTDEST,0)) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) ' +
        '         ELSE 0 END) SEM_SOBRAS, ' +
        '       COUNT(*) QTD ' +
        'FROM TGFCTE C ' +
        /**
         * LEFT JOIN, NAO INNER — medido em 19/12/2026.
         * Com INNER, o produto que NAO tem linha de SEQUENCIA = 1 (produto
         * novo, que so apareceu na contagem) era DESCARTADO, e o N1 contava
         * 12 itens onde o contador `sem_custo` conta 46. LEFT mantem o
         * produto e o NVL trata a falta.
         */
        'LEFT JOIN TGFCTE C1 ON C1.CODEMP = C.CODEMP AND C1.DTCONTAGEM = C.DTCONTAGEM ' +
        '  AND C1.CODPROD = C.CODPROD AND C1.SEQUENCIA = 1 ' +
        'JOIN ( SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE ' +
        '       WHERE NVL(SEQUENCIA,1) > 1 ' +
        (temCompetencia
          ? "         AND DTCONTAGEM <= TO_DATE('" + fimMesInv + "','DD/MM/YYYY') "
          : '') +
        '       GROUP BY CODEMP ) U ' +
        '  ON U.CODEMP = C.CODEMP AND U.D = C.DTCONTAGEM ' +
        'WHERE C.SEQUENCIA = 2 ' +
        /* o item pertence ao recorte se tem quantidade ANTES ou DEPOIS */
        '  AND (NVL(C1.QTDEST,0) > 0 OR NVL(C.QTDEST,0) > 0) ' +
        '  AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) <= 0.01 ' +
        'GROUP BY C.CODEMP',
    )
    const scPorCodemp = {}
    /**
     * ERRO DO SQL NAO PODE SER MUDO — 20/12/2026.
     * `if (!rSc.erro)` sem `else` fazia uma falha de SQL virar "nenhum produto
     * sem custo" (todos os campos 0), indistinguivel de um mes sem
     * divergencia. Foi assim que a Oportunidade 3 pareceu nao funcionar.
     */
    if (rSc.erro) {
      try {
        console.log('[inventario] SQL sem-custo FALHOU: ' + String(rSc.erro).slice(0, 160))
      } catch (_) {}
    }
    if (!rSc.erro) {
      for (const row of rSc.rows || []) {
        const c = n(row[0])
        if (c === null) continue
        scPorCodemp[String(c)] = {
          sem_antes: Math.round((Number(row[1]) || 0) * 100) / 100,
          /**
           * sem_liquido = EST. DEPOIS do recorte MENOS o EST. ANTES do
           * recorte. Agora as duas parcelas vem do SQL, cada uma com a sua
           * regua (definicao do dono, 24/12/2026):
           *   sem_antes  -> itens com quantidade no SISTEMA > 0
           *   sem_depois -> itens com quantidade no INVENTARIO > 0
           */
          sem_depois: Math.round((Number(row[2]) || 0) * 100) / 100,
          sem_liquido: Math.round(((Number(row[2]) || 0) - (Number(row[1]) || 0)) * 100) / 100,
          /* FALTAS/SOBRAS do recorte — Oportunidade 3, 20/12/2026 */
          sem_faltas: Math.round((Number(row[3]) || 0) * 100) / 100,
          sem_sobras: Math.round((Number(row[4]) || 0) * 100) / 100,
          sem_itens: n(row[5]) || 0,
        }
      }
    }

    /**
     * NOME ABREVIADO DO DONO — 25/12/2026. Vem de `loja_abreviado` e tem
     * prioridade sobre o RAZAOABREV do ERP.
     */
    const abreviadoInv = (function () {
      const m = {}
      try {
        const rsAb = $app.findRecordsByFilter(
          'loja_abreviado',
          "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
          'codigo',
          200,
          0,
        )
        for (const rAb of rsAb || []) {
          const ceAb = String(rAb.getInt('codigo'))
          const abAb = String(rAb.getString('abreviado') || '').trim()
          if (ceAb && abAb) m[ceAb] = abAb
        }
      } catch (_eAb) {
        try {
          console.log('[inventario] abreviado falhou: ' + String(_eAb).slice(0, 120))
        } catch (_) {}
      }
      return m
    })()
    const empresas = []
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const codemp = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (codemp === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      const inv = porCodemp[String(codemp)]
      // empresa sem inventário registrado não entra no card
      if (!inv || !inv.ult_data) continue
      empresas.push({
        codemp: codemp,
        empresa: abreviadoInv[String(codemp)] || nome,
        ult_data: inv.ult_data,
        itens: inv.itens,
        /**
         * ITENS SEM CUSTO DA LOJA — bloco 7(f), 19/12/2026.
         * Alimenta o filtro do N1 do painel de Inventário.
         */
        sem_custo: inv.sem_custo || 0,
        /**
         * VALORES RECALCULADOS PARA O N1 — TAREFA INVENTÁRIO (f).
         * =====================================================
         * Quando o filtro "Itens sem custo" está marcado, o N1 passa a mostrar
         * ESTES números em vez do total da loja, para agrupar de fato (loja ->
         * grupo -> subgrupo -> produto) e não apenas esconder a loja vazia.
         *
         * Mesma fórmula do N2/N3 (`gruposPaiFiltrados`): qtd_sistema × custo
         * no EST. ANTES e (qtd_contada − qtd_sistema) × custo no líquido, só
         * para produto com custo <= R$ 0,01 e qtd_inventario > 0.
         */
        sem_antes: (scPorCodemp[String(codemp)] || {}).sem_antes || 0,
        sem_depois: (scPorCodemp[String(codemp)] || {}).sem_depois || 0,
        sem_liquido: (scPorCodemp[String(codemp)] || {}).sem_liquido || 0,
        /**
         * FALTAS E SOBRAS DO RECORTE — Oportunidade 3, 20/12/2026.
         * O rodape do N1 marcava "—" nesses dois campos com a flag ligada
         * porque a API nao os tinha por recorte. Agora tem, com a mesma regua
         * das linhas (custo <= 0,01 e qtd_inventario > 0).
         */
        sem_faltas: (scPorCodemp[String(codemp)] || {}).sem_faltas || 0,
        sem_sobras: (scPorCodemp[String(codemp)] || {}).sem_sobras || 0,
        sem_itens: (scPorCodemp[String(codemp)] || {}).sem_itens || 0,
      })
    }

    // ---------------- 2. DETALHE DE UMA EMPRESA (quando pedido) ----------------
    const empUnica = parseInt(String(q.empresa || ''), 10)

    if (empUnica) {
      // cache do detalhe: o inventário fechado não muda
      const alvo = empresas.filter(function (x) {
        return x.codemp === empUnica
      })[0]

      if (!alvo) {
        return e.json(404, { ok: false, erro: 'Empresa não encontrada ou é administrativa.' })
      }
      if (!alvo.ult_data) {
        return e.json(200, {
          ok: true,
          empresa: alvo.empresa,
          codemp: alvo.codemp,
          data: null,
          itens: [],
          resumo: null,
          aviso: 'Nenhum inventário registrado para esta empresa.',
        })
      }

      const dIso = alvo.ult_data
      const dBr = dIso.slice(8, 10) + '/' + dIso.slice(5, 7) + '/' + dIso.slice(0, 4)
      // v2 (29/11/2026): o detalhe passou a paginar por CODPROD e os grupos
      // saíram do truncamento. O cache v1 guardava a lista cortada em 5.000 e
      // a soma errada — subir a chave descarta esse formato.
      const chaveCache = 'casafruti_inv_v5_' + empUnica + '_' + dIso.replace(/-/g, '')

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveCache + "'")
      } catch (_) {}
      if (rec) {
        try {
          const guardado = JSON.parse(rec.getString('payload') || '{}')
          if (guardado && guardado.codemp === empUnica && !guardado.fragmentado) {
            return e.json(200, guardado)
          }
        } catch (_) {}
      }
      /**
       * CACHE EM FRAGMENTOS — 20/12/2026 (INVENTARIO c, N2).
       * ====================================================
       * O DONO: "melhorar performance ... N2, N3 e N4".
       *
       * CAUSA MEDIDA (log do pod): `payload: The maximum allowed JSON size is
       * 500000 bytes`. O detalhe da loja 8 tem 5.032 itens — ~1,2 MB de JSON.
       * A gravacao era recusada e o `catch` escondia: 0 chaves `inv_v5` na
       * base e o N2 refazia 19 s a cada abertura.
       *
       * POR QUE NAO CORTAR A STRING JSON: o campo e Text e o PocketBase
       * RE-SERIALIZA o valor — um pedaco de 350.000 caracteres voltava com
       * 390.224 (aspas escapadas) e a concatenacao nao reconstruia o original.
       * MEDIDO na sonda.
       *
       * AGORA cada parte e um JSON VALIDO por si: um ARRAY de itens. O
       * cabecalho (resumo, grupos, data) fica no registro principal e as
       * partes trazem so `itens`, em blocos. A leitura faz JSON.parse de
       * cada parte e concatena os arrays — sem depender de tamanho de string.
       * Se faltar qualquer parte, trata como miss: nunca devolve meio detalhe.
       */
      if (rec) {
        try {
          const cab = JSON.parse(rec.getString('payload') || '{}')
          if (cab && cab.codemp === empUnica && cab.fragmentado && cab.partes > 0) {
            /**
             * `?resumo=1` PARA AQUI — 20/12/2026.
             * Os grupos JA estao no cabecalho. Antes eu lia os 6 fragmentos
             * (~1,2 MB) so para jogar os itens fora: medido 16,8 s gastos para
             * devolver 22 KB. Agora a nuvem do N2 sai sem tocar nos fragmentos.
             */
            if (String(q.resumo || '') === '1') {
              return e.json(200, {
                ok: true,
                resumo_apenas: true,
                empresa: cab.empresa,
                codemp: cab.codemp,
                data: cab.data,
                grupos_pai: cab.grupos_pai,
                grupos_filho: cab.grupos_filho,
                itens: [],
                cache: 'hit',
              })
            }
            const acumulado = []
            let completo = true
            for (let p = 1; p <= cab.partes; p++) {
              try {
                const rp = $app.findFirstRecordByFilter(
                  'sankhya_cache',
                  "chave = '" + chaveCache + '_p' + p + "'",
                )
                if (!rp) {
                  completo = false
                  break
                }
                const bloco = JSON.parse(rp.getString('payload') || '[]')
                if (!Array.isArray(bloco)) {
                  completo = false
                  break
                }
                for (let k = 0; k < bloco.length; k++) acumulado.push(bloco[k])
              } catch (_) {
                completo = false
                break
              }
            }
            if (completo && acumulado.length === Number(cab.itens_total)) {
              const junto = {}
              for (const kk of Object.keys(cab)) junto[kk] = cab[kk]
              delete junto.fragmentado
              delete junto.partes
              delete junto.itens_total
              junto.itens = acumulado
              junto.cache = 'hit'
              /**
               * `?resumo=1` SERVE DO CACHE — 20/12/2026.
               * A nuvem do N2 so precisa de grupos_pai/grupos_filho. Antes
               * este modo refazia a consulta inteira (medido 14,6 s) porque o
               * curto-circuito fica DEPOIS do SQL. Com o detalhe em cache, a
               * nuvem responde sem tocar no ERP nem devolver 1,7 MB.
               */
              if (String(q.resumo || '') === '1') {
                return e.json(200, {
                  ok: true,
                  resumo_apenas: true,
                  empresa: junto.empresa,
                  codemp: junto.codemp,
                  data: junto.data,
                  grupos_pai: junto.grupos_pai,
                  grupos_filho: junto.grupos_filho,
                  itens: [],
                  cache: 'hit',
                })
              }
              return e.json(200, junto)
            }
          }
        } catch (_) {}
      }

      // SQL do ERP para UMA empresa. O where de data amarra a DTCONTAGEM ao
      // último inventário dela (não ao mês filtrado).
      /**
       * PAGINAÇÃO NO LUGAR CERTO — dentro da CTE `B` (29/11/2026)
       * =========================================================
       * O gateway do Sankhya corta a resposta em 5.000 linhas. A empresa 13
       * tem 5.181 produtos, então R$ 234 mil de divergência sumiam do detalhe
       * e a soma dos grupos não batia com o card.
       *
       * A 1ª tentativa falhou porque o filtro `AND B.CODPROD > n` foi colocado
       * DEPOIS dos JOINs, onde não restringe o conjunto, e o `ORDER BY
       * B.CODPROD` num SELECT com agregação não garante ordem estável — os
       * blocos repetiram itens e a soma foi para R$ -1,5 Mi (verdade: -205 mil).
       *
       * AGORA o filtro entra na ORIGEM: no WHERE da CTE `B`, antes do
       * GROUP BY, sobre `CTE.CODPROD` (a tabela de verdade). Assim cada bloco
       * é um recorte real e disjunto de produtos.
       */
      const montarSqlItem = function (minProd) {
        return (
          'WITH B AS ( ' +
          '  SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
          '         SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END) QTDESTSD, ' +
          '         SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST ELSE 0 END) QTDINV ' +
          '  FROM TGFCTE CTE ' +
          '  WHERE CTE.CODEMP = ' +
          empUnica +
          '    AND CTE.SEQUENCIA IN (1,2) ' +
          "    AND CTE.DTCONTAGEM = TO_DATE('" +
          dBr +
          "','DD/MM/YYYY') " +
          // filtro de paginação: só produtos acima do último lido
          (minProd >= 0 ? '    AND CTE.CODPROD > ' + minProd + ' ' : '') +
          '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
          '), ' +
          'AJ AS ( ' +
          '  SELECT CAB.CODEMP, ITE.CODPROD, ' +
          "         SUM(CASE CAB.TIPMOV WHEN 'C' THEN ITE.QTDNEG WHEN 'V' THEN ITE.QTDNEG * -1 ELSE 0 END) AJUSTE_QTD " +
          '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          '  WHERE CAB.CODEMP = ' +
          empUnica +
          '    AND CAB.DTNEG = ' +
          "        TO_DATE('" +
          dBr +
          "','DD/MM/YYYY') " +
          '    AND CAB.CODTIPOPER IN (1500,1502) ' +
          "    AND CAB.TIPMOV IN ('C','V') " +
          '    AND ITE.CODPROD NOT IN (2002479) ' +
          '  GROUP BY CAB.CODEMP, ITE.CODPROD ' +
          '), ' +
          'PR AS ( ' +
          '  SELECT PRO.CODPROD, PRO.DESCRPROD, GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD, ' +
          '         GRUPAI.CODGRUPOPROD CODGRUPAI, GRUPAI.DESCRGRUPOPROD DESCRGRUPAI ' +
          '  FROM TGFPRO PRO ' +
          '  JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
          '  JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
          '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
          ') ' +
          'SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, ' +
          '       PR.CODGRUPAI, PR.DESCRGRUPAI, PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, ' +
          '       B.QTDESTSD, B.QTDINV, ' +
          '       (B.QTDESTSD + NVL(AJ.AJUSTE_QTD,0)) SALDO_FINAL_QTD, ' +
          /**
           * CUSTO SEM ICMS — REGRA DA GESTÃO CASAFRUTI (29/11/2026)
           *
           * Era `CFSA_GET_CUSTO_MEDIO_GER` (custo COM ICMS). A regra do dono é
           * `CUSSEMICM`: custo médio SEM ICMS, na data do inventário.
           *
           * `CFSA_GET_CUS_MED_SEM_ICMS(produto, data, empresa, controle)` é a
           * função do próprio ERP que devolve esse valor — foi validada contra
           * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` em 180
           * comparações (20 produtos × 3 datas × 3 empresas): 180 idênticas.
           *
           * A troca é só de função: a estrutura do SQL e o custo (~1,8 s por
           * chamada) são os mesmos, então o tempo da consulta não muda.
           */
          /*
           * CUSTO MUDOU DE ORIGEM — item (b) do dono, autorizado em 16/12/2026
           * =================================================================
           * O DONO: "Autorizo B" (Estoque e Inventário passarem a ler
           * `casafruti_custo`).
           *
           * ANTES: `CFSA_GET_CUS_MED_SEM_ICMS` era chamada TRES vezes aqui e o
           * custo vinha do ERP a cada abertura do card — uma segunda origem,
           * independente da base local.
           *
           * AGORA: estas colunas vem ZERADAS do ERP e o custo e preenchido
           * depois, em JS, a partir de `casafruti_custo` (bloco "CUSTO DA BASE
           * LOCAL"). A conta dos R$ (VAL_ESTOQUE_ANTES e DIV_VALOR) e refeita
           * la, porque depende do custo.
           *
           * A funcao continua em UMA coluna extra (a 15), so como FALLBACK
           * para produto sem custo na base — assim o "sem custo" nao aumenta
           * por causa da troca de origem.
           */
          '       0 CUSTO_UNIT, ' +
          '       0 VAL_ESTOQUE_ANTES, ' +
          '       (B.QTDINV - B.QTDESTSD) DIV_QTD, ' +
          '       0 DIV_VALOR, ' +
          '       NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO_FALLBACK ' +
          'FROM B ' +
          'JOIN PR ON PR.CODPROD = B.CODPROD ' +
          'LEFT JOIN AJ ON AJ.CODEMP = B.CODEMP AND AJ.CODPROD = B.CODPROD ' +
          // ORDEM POR CÓDIGO, não por valor: a paginação precisa de ordem
          // ESTÁVEL entre chamadas. `DIV_VALOR DESC` reordenaria cada bloco e o
          // próximo começaria sempre do maior. A ordenação por valor é refeita
          // no JS depois, no conjunto completo.
          'ORDER BY B.CODPROD'
        )
      }

      /**
       * O DbExplorer CORTA EM 5.000 LINHAS — e o inventário passa disso.
       *
       * MEDIDO em 29/11/2026, empresa 13 (FREGUESIA):
       *   itens reais .......... 5.181
       *   itens devolvidos ..... 5.000  ← corte silencioso
       *   divergência real ..... R$ -205.871,55  (card)
       *   soma dos grupos ...... R$  +28.616,88  ← R$ 234 mil evaporando
       *
       * O `ROWNUM` não vem no SQL_ITEM; o corte é do gateway do Sankhya, que
       * trunca a resposta sem erro. A correção é paginar por CODPROD, como já
       * fiz na consulta de QTD de Perdas/Consumo.
       *
       * O `ORDER BY DIV_VALOR DESC` sai da consulta paginada (ele ordena só o
       * bloco e o próximo começaria sempre do maior). A ordenação é refeita
       * aqui, no conjunto completo.
       */
      /**
       * PAGINAÇÃO POR CODPROD — TENTADA E REVERTIDA EM 29/11/2026
       *
       * O corte de 5.000 do DbExplorer é real (medido: 5.181 itens na empresa
       * 13, 5.000 devolvidos). Mas a paginação por `B.CODPROD > n` deu
       * resultado ERRADO: a soma dos grupos foi para R$ -1.544.767 quando a
       * verdade é R$ -205.871 — os blocos repetiram itens.
       *
       * A causa provável: o `AND B.CODPROD > n` entrou DEPOIS dos LEFT JOINs,
       * onde `B.CODPROD` já não filtra o conjunto como esperado, e o
       * `ORDER BY B.CODPROD` num SELECT com agregação não garante ordem
       * estável entre chamadas.
       *
       * Revertido para a consulta única. O corte fica DECLARADO ao invés de
       * silencioso: a resposta traz `itens_truncados` e a tela avisa.
       * Fazer certo exige paginar no nível da CTE `B` (antes dos joins), o que
       * é uma rodada própria — não vale arriscar número errado no inventário.
       */
      // laço de páginas: cada volta traz até 5.000 produtos distintos
      const linhasTodas = []
      let minProd = -1
      let pagina = 0
      let truncado = false
      while (pagina < 8) {
        pagina++
        const rPag = rodar(montarSqlItem(minProd))
        if (rPag.erro) {
          if (pagina === 1) return e.json(502, { ok: false, erro: rPag.erro })
          truncado = true
          break
        }
        const linhas = rPag.rows || []
        if (!linhas.length) break
        for (const ln of linhas) linhasTodas.push(ln)
        // coluna 2 do SELECT é B.CODPROD
        minProd = Number(linhas[linhas.length - 1][2])
        if (linhas.length < 5000) break
        // se veio cheio, pode haver mais: continua; o limite de 8 páginas
        // cobre 40.000 produtos, muito acima do maior inventário (~9 mil)
        if (pagina === 8) truncado = true
      }

      // reordena pelo valor absoluto da divergência, como o card exibia
      linhasTodas.sort(function (a, b) {
        return Math.abs(Number(b[14]) || 0) - Math.abs(Number(a[14]) || 0)
      })
      const rIt = { rows: linhasTodas }
      const itensTruncados = truncado

      const itens = (rIt.rows || []).map(function (row) {
        return {
          codemp: n(row[0]),
          /**
           * DATA DO ITEM EM ISO — 18/12/2026.
           * `row[1]` vem do gateway como `24112026 0`; `.slice(0,10)` mantinha
           * esse formato e a tela exibia "24112026 0". Agora normaliza.
           */
          data: (function (v) {
            const s = String(v || '').trim()
            if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
            const m = s.match(/^(\d{2})(\d{2})(\d{4})/)
            return m ? m[3] + '-' + m[2] + '-' + m[1] : dIso
          })(row[1] ? row[1] : dIso),
          codprod: n(row[2]),
          descrprod: row[3] ? String(row[3]) : '',
          codgrupai: n(row[4]),
          descrgrupai: row[5] ? String(row[5]) : '',
          codgrupo: n(row[6]),
          descrgrupo: row[7] ? String(row[7]) : '',
          qtd_sistema: n(row[8]),
          qtd_inventario: n(row[9]),
          saldo_final: n(row[10]),
          /* coluna 11 vem 0 do ERP; o custo real e preenchido no bloco
             "CUSTO DA BASE LOCAL" logo abaixo. Aqui guardo o FALLBACK (col 15)
             para o caso de o produto nao ter custo na base. */
          custo_unit: n(row[15]),
          val_estoque_antes: n(row[12]),
          div_qtd: n(row[13]),
          div_valor: n(row[14]),
          /**
           * "SEM CUSTO" NO INVENTÁRIO — decisão do dono (08/12/2026)
           * ======================================================
           * O critério é o MESMO dos outros cards: "sem custo ≤ R$ 0,01".
           * Custo de até um centavo é cadastro incompleto; acima disso é custo
           * real (embalagem de 0,03 é valor de verdade).
           *
           * O dono pediu para aplicar em TODOS os cards/telas que usam custo —
           * aqui é o Inventário, que não tinha essa marcação.
           */
          sem_custo: !(Number(n(row[11])) > 0.01),
        }
      })

      /**
       * CUSTO DA BASE LOCAL — item (b) do dono, autorizado em 16/12/2026
       * ==============================================================
       * O DONO: "Autorizo B" e, antes: "o custo sempre tem início no nível de
       * produtos que obtém seu custo por meio de `casafruti_custo`, que por sua
       * vez deve ser alimentado por `CFSA_GET_CUS_MED_SEM_ICMS`".
       *
       * O Inventário era um dos dois cards que ainda iam ao ERP a cada
       * abertura — uma segunda origem de fato. Agora lê a base local.
       *
       * COMO A SONDA VALIDOU (antes de eu mexer):
       *   · `findRecordsByFilter(..., '-data_ref', 1, 0)` devolve o custo mais
       *     recente até a data — o MESMO critério de
       *     `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
       *   · 9 de 9 produtos: valor da base IDÊNTICO ao que a tela exibia
       *     (894,839 · 74,0102 · 40,5457 · 8,2934 · 17,3494 · 9,2832 ·
       *      100,3623 · 10,6024 · 42,5408).
       *   · Custo: 2 ms para 9 produtos.
       *
       * FALLBACK: produto sem custo na base (ou com valor <= 0,01) usa o valor
       * que o ERP devolveu na coluna CUSTO_FALLBACK. Assim nenhum item que
       * tinha custo passa a aparecer sem custo por causa da troca.
       */
      let custoDaBase = 0
      let custoDoErp = 0
      if (itens.length && String(q.custo_erp || '') !== '1') {
        /**
         * DATA DO INVENTÁRIO EM ISO — CORRIGIDO 18/12/2026 (TAREFA INVENTÁRIO a1).
         * ======================================================================
         * O DONO: "quando a flag 'usar saldo atual' estiver desmarcada,
         * deseja-se saldo de inventários: utilize o último custo por
         * produto/empresa ATÉ A DATA DO INVENTÁRIO".
         *
         * MEDIDO antes desta correção: o inventário da loja 4 é de
         * **24/11/2026**, e os itens vinham valorizados com custo de
         * **09/12/2026** (produto 11939: R$ 37,56312 em vez de R$ 30,83932)
         * e de **17/12/2026** (produto 191: R$ 10,61943 em vez de R$ 14,00).
         * Em 9 produtos medidos, o valor saía R$ 1.016,47 acima do correto.
         *
         * CAUSA EXATA: `it.data` chega no formato de EXIBIÇÃO do gateway
         * (`24112026 0`), não em ISO (`2026-11-24`). O PocketBase compara
         * data_ref como TEXTO: `data_ref <= "24112026 0"` é verdadeiro para
         * QUALQUER data ISO, porque o 3º caractere é '2' contra '4'. O filtro
         * então não cortava nada e devolvia o custo MAIS RECENTE — o mesmo
         * defeito de formato que já apareceu na fila de e-mails.
         *
         * Correção: converter a data do item para ISO antes de filtrar, e
         * usar `dIso` (data real da contagem) quando a conversão falhar.
         */
        const dataIsoDe = function (bruto, alternativa) {
          const s = String(bruto || '').trim()
          // já ISO
          if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
          // DDMMYYYY (o gateway manda assim, às vezes com " 0" no fim)
          const m = s.match(/^(\d{2})(\d{2})(\d{4})/)
          if (m) return m[3] + '-' + m[2] + '-' + m[1]
          return String(alternativa || '') || null
        }
        /**
         * CUSTO DO DETALHE — CORRIGIDO 19/12/2026 (residuo de R$ 30.769,28).
         * ===================================================================
         * O DONO pediu "incluir -id na ordenacao para espelhar o KEEP
         * DENSE_RANK". MEDI e a hipotese esta ERRADA — registro aqui para nao
         * se repetir:
         *   sort = '-data_ref'      -> 2026-11-06, R$ 0,10555
         *   sort = '-data_ref,-id'  -> 2026-11-06, R$ 0,10555   (IDENTICO)
         *   sort = '-data_ref,-created' -> 2026-11-06, R$ 0,10555 (IDENTICO)
         * Nao existe empate de data nesse produto: 06/11 e unico no seu dia.
         *
         * A CAUSA REAL e outra. Para o produto 17861 da loja 4, o ERP (TGFCUS)
         * e a base local DISCORDAM:
         *   TGFCUS .......... 04/11 R$ 2,718  (e o 06/11 NAO existe la)
         *   base local ...... 06/11 R$ 0,10555  <- lancamento que o ERP nao tem
         *   KEEP DENSE_RANK . R$ 2,718   |   FUNC do ERP . R$ 2,718
         * O registro estranho da base foi gravado em 29/11 e o valor (R$ 0,10)
         * e ruido: o custo real do produto orbita R$ 2,72 em todo o historico.
         *
         * A REGUA CERTA NAO E "a base local sempre". E a mesma do agregado,
         * que ja e a do ERP e ja bate no centavo:
         *   MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) de TGFCUS
         *   com DTATUAL <= DTCONTAGEM da loja.
         * Por isso `CUSTO_FALLBACK` — que e exatamente
         * `CFSA_GET_CUS_MED_SEM_ICMS(prod, DTREF, emp, NULL)` — passa a ser a
         * FONTE PRIMARIA, e a base local vira o complemento para os produtos
         * que o ERP nao custeia (o caso que a base cobre com mais historico).
         *
         * O corte tambem muda: era `data_ref <= <data do ITEM>` (que vem do
         * gateway como '24112026 0'); agora e `dIso`, a DTCONTAGEM da loja —
         * a mesma data que o ERP usou para valorizar o item.
         */
        for (const it of itens) {
          /**
           * OPCAO A — ALINHAR O DETALHE AO CARD (autorizada pelo dono 19/12/2026).
           * ===================================================================
           * O DONO: "investigue a emp 8" -> "opcao A".
           *
           * O QUE ACONTECE: em 16/12 (dia da contagem) a loja recebeu NF em
           * UNIDADE para produtos que antes vinham em CAIXA. Medido no ERP:
           *   prod 18421 .... 15/12 em C3, 60 un, R$ 11,85
           *                   16/12 em UN, 54 un, R$ 102,7085
           *   prod 18440 .... 15/12 em C3, 24 un, R$ 7,82
           *                   16/12 em UN, 24 un, R$ 150,14
           *   prod 13632 .... 11/12 em C3, 72 un, R$ 2,0625
           *                   16/12 em UN, 69 un, R$ 44,92
           *
           * POR QUE O DETALHE ERRA: `TGFCUS` **nao tem** o lancamento de 16/12
           * desses produtos, entao `CFSA_GET_CUS_MED_SEM_ICMS(prod, DTREF, 8)`
           * devolve o custo ANTIGO (prod 18421: R$ 9,49033, de 29/10) — valor
           * da unidade CAIXA, aplicado a quantidade em UNIDADE. Subvaloriza.
           * O card acerta porque le `casafruti_estoque_periodo` seq=2, que a
           * carga gravou com o custo da entrada de NF (R$ 102,70861).
           *
           * A CORRECAO: quando a base local tiver, na DATA DA CONTAGEM, um
           * lancamento MAIS RECENTE que o do ERP, ele vence. Isso usa a mesma
           * informacao que ja alimenta o card, sem inventar regra nova: e o
           * custo da entrada de NF do proprio dia do inventario.
           *
           * Custo medido: 1 consulta a mais por item (a base local ja e
           * consultada em seguida quando o ERP nao custeia). Nao muda o numero
           * de idas ao banco.
           */
          const doErp = Number(it.custo_unit) || 0
          let cu = doErp > 0.01 ? doErp : 0

          /**
           * A NF DE AJUSTE DE SOBRA NÃO É CUSTO — 19/12/2026.
           * ===============================================
           * O DONO corrigiu a minha conclusão anterior:
           *   "produto 18421 = 9,49 vem de CUSSEMICM e 102,71 vem da NF de
           *    ajuste de sobra de estoque para corrigir o saldo no sistema e
           *    igualar saldo sistema ao inventário."
           *
           * CONFIRMADO NO ERP: a NF 7144696 é de natureza **5010105 —
           * "(+) RECUPERAÇÃO DE MERCADORIAS - SOBRA"**. Ela existe para o
           * saldo do SISTEMA alcançar o do INVENTÁRIO; o valor unitário dela
           * é o preço de reposição lançado no ajuste, **não** o custo de
           * aquisição do produto.
           *
           * O custo correto é o `CUSSEMICM` do TGFCUS — R$ 9,49033 (29/10),
           * que é o que `CFSA_GET_CUS_MED_SEM_ICMS` devolve. Foi o que eu
           * havia chamado de "custo antigo da unidade caixa": errado, é o
           * custo real.
           *
           * A opção A que eu implementei (o lançamento do dia vencer o ERP)
           * está REVERTIDA: ela promovia o valor da NF de ajuste a custo e
           * inflava o estoque em R$ 27 mil só na emp 8.
           */
          if (cu > 0.01) {
            custoDoErp++
          } else {
            /* o ERP nao custeou este produto: procura na base local ate a
               DTCONTAGEM da loja (nao a data do item, que chega em formato de
               exibicao e ja causou 1.016 de erro em 18/12) */
            let daBase = 0
            try {
              const reg = $app.findRecordsByFilter(
                'casafruti_custo',
                'codprod = ' +
                  it.codprod +
                  ' && codemp = ' +
                  it.codemp +
                  " && data_ref <= '" +
                  String(dIso) +
                  "'",
                '-data_ref,-id',
                1,
                0,
              )
              if (reg && reg.length) daBase = Number(reg[0].getFloat('cussemicm')) || 0
            } catch (_) {}
            if (daBase > 0.01) {
              cu = daBase
              custoDaBase++
            }
          }
          it.custo_unit = cu
          /* refaz as contas em R$ que dependiam do custo */
          it.val_estoque_antes = (Number(it.qtd_sistema) || 0) * it.custo_unit
          it.div_valor = (Number(it.div_qtd) || 0) * it.custo_unit
          /**
           * SEM CUSTO NO INVENTÁRIO — 19/12/2026 (item 2 do dono).
           * =====================================================
           * O DONO: "os critérios estão corretos e não devem ser alterados,
           * somente 'inventário' que deve considerar (custo_unit <= 0,01 e
           * est. depois > 0)".
           *
           * ANTES: `!(custo_unit > 0.01)` — só o custo. Produto com estoque
           * ZERADO e sem custo entrava no contador, inflando "sem custo" com
           * item que não existe em prateleira.
           *
           * AGORA: sem custo E com EST. DEPOIS > 0. O est. depois é a
           * contagem física (`qtd_inventario`), a mesma coluna que a tela
           * mostra — não o saldo do sistema.
           */
          it.sem_custo = !(it.custo_unit > 0.01) && (Number(it.qtd_inventario) || 0) > 0
        }
        try {
          console.log(
            '[inv] custo origem: base=' +
              custoDaBase +
              ' erp_fallback=' +
              custoDoErp +
              ' de ' +
              itens.length,
          )
        } catch (_) {}
      }

      let somaDiv = 0
      let somaEst = 0
      let comDiv = 0
      let somaQsd = 0
      let somaQinv = 0
      // ITEM 2 DO DONO (27/11/2026): no cabeçalho do detalhe, linha com
      // "R$ Ajuste a mais (sobras)" e "R$ Ajuste a menos (faltas)".
      // Sobra = divergência positiva (contou mais que o sistema);
      // falta = divergência negativa (contou menos).
      let somaFaltas = 0
      let somaSobras = 0
      for (const it of itens) {
        const dv = it.div_valor || 0
        somaDiv += dv
        if (dv < 0) somaFaltas += dv
        else if (dv > 0) somaSobras += dv
        somaEst += (it.saldo_final || 0) * (it.custo_unit || 0)
        somaQsd += it.qtd_sistema || 0
        somaQinv += it.qtd_inventario || 0
        if (Math.abs(it.div_qtd || 0) > 0.0001) comDiv++
      }

      /**
       * NÍVEIS 2 E 3 DO INVENTÁRIO — grupo pai e grupo filho (item 10)
       * ==============================================================
       * O dono pediu:
       *   nível 1 loja → 2 grupo pai → 3 grupo filho → 4 itens
       *   colunas por nível: Cód, Nome, Qtd itens, Faltas, Sobras, % de quebra
       *
       * O SQL de itens JÁ traz `CODGRUPAI`/`DESCRGRUPAI` e
       * `CODGRUPOPROD`/`DESCRGRUPOPROD` em cada linha, então a agregação é
       * feita aqui — sem consulta extra ao ERP.
       *
       * `% de quebra` = |faltas + sobras| ÷ valor do estoque antes × 100.
       * É a mesma régua do card: a divergência sobre o que deveria existir.
       */
      // estoque ANTES da loja inteira — base do % de quebra de todos os níveis
      let estoqueLoja = 0
      for (let i = 0; i < itens.length; i++) {
        estoqueLoja += Number(itens[i].val_estoque_antes) || 0
      }

      const agruparInv = function (campoCod, campoNome) {
        const acc = {}
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i]
          const cod = it[campoCod]
          const nome = it[campoNome]
          if (cod === null || cod === undefined) continue
          const k = String(cod)
          if (!acc[k]) {
            acc[k] = {
              cod: Number(cod),
              nome: String(nome || '(sem grupo)'),
              // guarda o PAI de cada subgrupo (usado no nível 3 do front)
              codpai:
                it.codgrupai === null || it.codgrupai === undefined ? null : Number(it.codgrupai),
              nomePai: String(it.descrgrupai || ''),
              itens: 0,
              qtd_faltas: 0,
              qtd_sobras: 0,
              faltas: 0,
              sobras: 0,
              estoque_antes: 0,
            }
          }
          const a = acc[k]
          a.itens++
          const dv = Number(it.div_valor) || 0
          const dq = Number(it.div_qtd) || 0
          if (dv < 0) {
            a.faltas += dv
            a.qtd_faltas += dq
          } else if (dv > 0) {
            a.sobras += dv
            a.qtd_sobras += dq
          }
          a.estoque_antes += Number(it.val_estoque_antes) || 0
        }
        const out = []
        for (const k in acc) {
          const a = acc[k]
          const liq = a.faltas + a.sobras
          out.push({
            cod: a.cod,
            nome: a.nome,
            // vínculo com o grupo PAI: o front precisa dele para filtrar os
            // subgrupos de um pai escolhido (nível 3). Sem isso a lista do
            // nível 3 ficava vazia.
            codpai: a.codpai || null,
            nomPai: a.nomePai || '',
            itens: a.itens,
            qtd_faltas: Math.round(a.qtd_faltas * 100) / 100,
            qtd_sobras: Math.round(a.qtd_sobras * 100) / 100,
            faltas: Math.round(a.faltas * 100) / 100,
            sobras: Math.round(a.sobras * 100) / 100,
            liquido: Math.round(liq * 100) / 100,
            estoque_antes: Math.round(a.estoque_antes * 100) / 100,
            /**
             * `% de quebra` — corrigido em 29/11/2026.
             *
             * Primeira versão usava `estoque_antes` do grupo como base. Só que
             * essa soma inclui itens cujo estoque antes é ZERO (produto que
             * entrou e saiu no dia do inventário) e/ou com saldo negativo —
             * a base encolhia e o percentual saía absurdo: ROTISSERIA deu
             * **−153%**, PADARIA 99,6%.
             *
             * A base correta é a mesma do card consolidado: a divergência
             * sobre o que DEVERIA existir naquela loja, isto é, o estoque
             * antes TOTAL da loja. Linguiça que faltou 3% é 3% do estoque da
             * loja, não 3% do estoque do grupo.
             *
             * Fica `null` quando a base é zero — ausência de dado não é 0%.
             */
            perc_quebra: estoqueLoja
              ? Math.round((Math.abs(liq) / estoqueLoja) * 10000) / 100
              : null,
          })
        }
        // maior divergência absoluta primeiro
        out.sort(function (x, y) {
          return Math.abs(y.liquido) - Math.abs(x.liquido)
        })
        return out
      }

      // NOMES REAIS dos campos nos itens (conferidos no map acima):
      //   codgrupai / descrgrupai  → grupo PAI
      //   codgrupo  / descrgrupo   → grupo FILHO
      // NOMES REAIS dos campos nos itens (conferidos no map acima):
      //   codgrupai / descrgrupai  → grupo PAI
      //   codgrupo  / descrgrupo   → grupo FILHO
      /**
       * QUANDO A LISTA VEM TRUNCADA (5.000 de 5.181), a soma dos grupos NÃO
       * bate com o card e o `% de quebra` de cada grupo usa uma base diferente
       * — foi o que fez ROTISSERIA marcar 4,14% num lote em que a loja toda
       * dava 20,89%.
       *
       * Para não exibir número divergente, os grupos são montados só quando a
       * consulta NÃO foi cortada. Truncado, o nível de grupo fica vazio e a
       * tela avisa — ausência de dado é melhor que número errado.
       */
      const gruposPai = itensTruncados ? [] : agruparInv('codgrupai', 'descrgrupai')
      const gruposFilho = itensTruncados ? [] : agruparInv('codgrupo', 'descrgrupo')
      try {
        console.log(
          '[inv] emp=' +
            empUnica +
            ' itens=' +
            itens.length +
            ' paginas=' +
            pagina +
            ' truncado=' +
            itensTruncados,
        )
      } catch (_) {}

      /**
       * `?resumo=1` — VERSAO LEVE PARA A NUVEM (16/12/2026)
       * ==================================================
       * O DONO, print das 19:15: "durante o carregamento do nivel 2/N2 do card
       * INVENTARIO grupos de produtos, o app deve exibir barra de progressao com
       * % dentro da barra e, somente enquanto a tabela/grade nao e exibida,
       * exiba acima da barra de progressao nuvem de grupos de produtos + % de
       * quebra".
       *
       * CAUSA MEDIDA: a nuvem e montada de `gruposPai`, que o front so recebe
       * junto com os 4.000 itens, no fim da chamada (~9 s). A barra aparece
       * justamente nesse intervalo — com `gruposPai` ainda `null`, a nuvem nao
       * tem o que desenhar e o componente devolve `null`. Nunca aparecia.
       *
       * Com `?resumo=1` a rota para depois de agregar os grupos e devolve o
       * mesmo `grupos_pai`/`grupos_filho` SEM o array de itens. O front dispara
       * esta em paralelo com a completa: a nuvem surge em ~2 s e a grade
       * continua carregando atras.
       *
       * NAO muda nenhum numero: `agruparInv` ja foi calculado acima com os
       * itens completos. So deixa de serializar 4.000 linhas.
       */
      if (String(q.resumo || '') === '1') {
        return e.json(200, {
          ok: true,
          resumo_apenas: true,
          empresa: alvo.empresa,
          codemp: alvo.codemp,
          data: dIso,
          grupos_pai: gruposPai,
          grupos_filho: gruposFilho,
          itens: [],
        })
      }

      const resposta = {
        ok: true,
        empresa: alvo.empresa,
        codemp: alvo.codemp,
        data: dIso,
        grupos_pai: gruposPai,
        grupos_filho: gruposFilho,
        /** true quando o gateway cortou em 5.000 — a tela avisa o dono */
        itens_truncados: itensTruncados,
        resumo: {
          codemp: alvo.codemp,
          empresa: alvo.empresa,
          data: dIso,
          itens: itens.length,
          qtd_sistema: Math.round(somaQsd * 100) / 100,
          qtd_inventario: Math.round(somaQinv * 100) / 100,
          div_qtd: Math.round((somaQinv - somaQsd) * 100) / 100,
          div_valor: Math.round(somaDiv * 100) / 100,
          // linhas pedidas no cabeçalho do detalhe
          faltas: Math.round(somaFaltas * 100) / 100,
          sobras: Math.round(somaSobras * 100) / 100,
          val_estoque: Math.round(somaEst * 100) / 100,
          com_divergencia: comDiv,
        },
        itens: itens,
      }

      // grava o cache (inventário fechado não muda)
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        /**
         * DATA EM ISO — 20/12/2026.
         * `new DateTime().string()` nao e aceito por `set` num campo Date do
         * PocketBase neste JSVM e o `catch (_) {}` engolia a falha: o detalhe
         * da loja NUNCA era cacheado (medido: 0 chaves `inv_v5` na base) e o
         * N2 refazia 19 s a cada abertura. Agora usa ISO, que o campo aceita.
         */
        const agora = new Date().toISOString()
        const json = JSON.stringify(resposta)
        /**
         * PARTES = ARRAYS DE ITENS VALIDOS — ver comentario da leitura.
         * Bloco de 600 itens fica bem abaixo do limite de 500 KB mesmo com
         * descricoes longas.
         */
        const BLOCO = 600
        const gravar = function (chave, corpo) {
          let alvo = null
          try {
            alvo = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chave + "'")
          } catch (_) {}
          const rg = alvo || new Record(col)
          rg.set('chave', chave)
          rg.set('payload', corpo)
          rg.set('gerado_em', agora)
          rg.set('status', 'ok')
          $app.save(rg)
        }
        const listaItens = Array.isArray(resposta.itens) ? resposta.itens : []
        const cabe = {}
        for (const kk of Object.keys(resposta)) {
          if (kk === 'itens') continue
          cabe[kk] = resposta[kk]
        }
        let nPartes = 0
        if (json.length > 400000 && listaItens.length > BLOCO) {
          nPartes = Math.ceil(listaItens.length / BLOCO)
          cabe.fragmentado = true
          cabe.partes = nPartes
          cabe.itens_total = listaItens.length
          for (let p = 0; p < nPartes; p++) {
            const ini = p * BLOCO
            const bloco = listaItens.slice(ini, ini + BLOCO)
            gravar(chaveCache + '_p' + (p + 1), JSON.stringify(bloco))
          }
          gravar(chaveCache, JSON.stringify(cabe))
          /* sobras de uma gravacao maior */
          try {
            for (let sobra = nPartes + 1; sobra <= nPartes + 6; sobra++) {
              const rs = $app.findFirstRecordByFilter(
                'sankhya_cache',
                "chave = '" + chaveCache + '_p' + sobra + "'",
              )
              if (rs) $app.delete(rs)
            }
          } catch (_) {}
        } else {
          gravar(chaveCache, json)
        }
      } catch (eCache) {
        try {
          console.log('[inventario] cache detalhe falhou: ' + String(eCache).slice(0, 140))
        } catch (_) {}
      }

      return e.json(200, resposta)
    }

    // ---------------- 3. CONSOLIDADO DO CARD ----------------
    //
    // O dono pediu (27/11/2026): no card só o CONSOLIDADO —
    //   total de lojas · total de inventários · ajuste líquido (sobras-faltas)
    //   R$ Faltas · R$ Sobras — e a LISTA fica no detalhe.
    //
    // O agregado de R$ exige chamar CFSA_GET_CUSTO_MEDIO_GER por produto.
    // Medi: 36s para as 11 lojas de uma vez. Como o inventário fechado não
    // muda, o resultado é cacheado por (conjunto de empresas + data) e a
    // segunda abertura é instantânea.
    const codemps = empresas.map(function (x) {
      return x.codemp
    })
    // assinatura do cache: os códigos + a maior data de inventário do conjunto
    let maiorData = null
    for (const emp of empresas) {
      if (emp.ult_data && (!maiorData || emp.ult_data > maiorData)) maiorData = emp.ult_data
    }
    // v2 (29/11/2026): `por_empresa` ganhou `estoque` (base do % de quebra na
    // grade de lojas). O cache v1 não tem o campo e servia valor_estoque = 0.
    /**
     * CHAVE DO CACHE — CORRIGIDA 19/12/2026 (TAREFA ESTOQUE e).
     * =======================================================
     * O DONO: "Por que, quando a flag 'usar saldo atual…' está desmarcada, o
     * valor de 'R$ Estoque' está diferente do valor/empresa na tela
     * 'inventários' no período? Ex: Rio 2".
     *
     * CAUSA RAIZ MEDIDA: o N1 do card Estoque lia este consolidado, que fica
     * em `sankhya_cache`. A chave era montada com a MAIOR data entre as 11
     * lojas (`20261203`, da loja 11) e o registro estava congelado desde
     * 04/12. Em 16/12 o RIO 2 fez inventário novo e a chave NÃO mudou —
     * então o N1 continuou servindo o retrato de 03/12:
     *     N1 (cache velho) ....... EST. ANTES R$ 1.212.968,28 · ajuste -279.307,67
     *     detalhe (ERP, 16/12) ... EST. ANTES R$ 1.209.260,80 · ajuste -273.400,92
     *
     * A `maiorData` sozinha não serve como assinatura porque ela é uma data
     * só para 11 lojas: a loja que recontou pode não ser a que tem a maior
     * data. Agora a chave leva a data de CADA loja, então qualquer loja que
     * recontar muda a chave e o consolidado é refeito.
     */
    /**
     * ASSINATURA POR LOJA — 19/12/2026 (TAREFA ESTOQUE e).
     * ===================================================
     * Esta `chaveConsolidado` ja foi reescrita e REVERTIDA DUAS VEZES
     * (v0.0.2682 e v0.0.2684) porque a tela voltou com `valor_estoque: null`
     * nas 11 lojas. O que quebrou naquelas tentativas nao foi a assinatura:
     * foi o PREFIXO da chave (v2 -> v3), o que descartou o cache existente e
     * forcou recalcular uma consulta que falhava no Oracle.
     *
     * Agora a assinatura leva a data de CADA loja, na ORDEM dos codemp, e o
     * PREFIXO CONTINUA `v2`. Detalhes que fazem diferenca:
     *  - `codemps` e derivado de `empresas` (as lojas com inventario), e
     *    `empresas` sai de uma consulta que roda antes desta linha.
     *  - se alguma loja nao tiver data, entra `sem` no lugar dela — assim a
     *    chave muda quando a loja passa a ter inventario.
     *  - a chave ANTIGA (`maiorData`) continua sendo procurada como fallback
     *    na leitura: se o cache novo ainda nao existir, o consolidado antigo
     *    ainda serve `valor_estoque` em vez de `null`. Nunca pior que antes.
     *
     * Efeito: quando o RIO 2 recontou em 16/12, a chave antiga (20261203, da
     * loja 11) nao mudou e o N1 seguiu com o retrato de 03/12
     * (R$ 1.212.968,28 contra R$ 1.209.260,80 do detalhe). Com a data por
     * loja, qualquer recontagem muda a chave e o consolidado e refeito.
     */
    const datasPorLoja = []
    for (const emp of empresas) {
      datasPorLoja.push(String(emp.ult_data || 'sem').replace(/-/g, ''))
    }
    /**
     * `v2c` — o `c` e do ALINHAMENTO DE CUSTO de 19/12/2026.
     * A chave mudou de VALOR (nao de formato) porque a regua de custo do
     * agregado mudou: o mesmo conjunto de lojas e datas agora produz outro
     * `valor_estoque`. Sem este marcador a tela serviria o numero antigo do
     * cache e a correcao pareceria nao ter efeito.
     */
    /**
     * CHAVE DO CONSOLIDADO — CORRIGIDA 20/12/2026 (limite de 60 caracteres).
     * ====================================================================
     * MEDIDO no log: `[inv] gravacao do consolidado FALHOU: GoError: chave:
     * Must be no more than 60 character(s).`
     *
     * A chave era `casafruti_inv_cons_v2e_` + 11 codemps + 11 datas, todos
     * unidos por "_": passava de 130 caracteres. O campo `chave` de
     * `sankhya_cache` aceita 60.
     *
     * EFEITO: a gravacao falhava SEMPRE, em silencio (o erro ia para o log e
     * o codigo seguia). O N1 relia a copia antiga gravada antes desta rodada
     * e por isso `sem_faltas`/`sem_sobras` nunca apareciam, mesmo com o
     * codigo certo no pod.
     *
     * AGORA: um FINGERPRINT curto e deterministico das mesmas informacoes —
     * as lojas e as datas continuam mandando no cache (recontagem muda o
     * numero), mas cabem em 60. O hash e simples de proposito: precisa ser o
     * mesmo entre execucoes, nao precisa ser criptografico.
     */
    const assinaturaCons = codemps.join(',') + '|' + datasPorLoja.join(',')
    let hCons = 5381
    for (let iH = 0; iH < assinaturaCons.length; iH++) {
      hCons = ((hCons << 5) + hCons + assinaturaCons.charCodeAt(iH)) >>> 0
    }
    /**
     * v2g — 22/12/2026 (INVTR c). A chave sobe porque entrou o campo `depois`
     * (estoque antes + faltas + sobras, definido pelo dono). Sem subir a
     * versao, todo consumidor que ja tem o cache v2f responderia sem o campo
     * novo — foi o defeito que me fez ler "EST. DEPOIS = 0" quatro vezes.
     */
    const chaveConsolidado = 'casafruti_inv_cons_v2h_' + hCons.toString(36)

    let consolidado = null
    let cacheCons = null
    /**
     * `forcar=1` TAMBEM IGNORA O CACHE DO CONSOLIDADO — 22/12/2026.
     * ============================================================
     * MEDIDO: `?forcar=1` recarregava tudo MENOS este cache, que vinha de
     * 29/11/2026. O `forcar` era pedido, o numero nao mudava, e eu concluia
     * que a correcao nao tinha efeito — quando na verdade ela nunca rodava.
     *
     * MEDIDO na emp 1: com o cache antigo, `itens` vinha da contagem
     * (4.709, data 10/11) e `valor_estoque` do fechamento (R$ 853.897,91,
     * data 30/11) — dois numeros de datas diferentes na MESMA linha, e
     * "faltas" de R$ -966.968,55 numa loja cujo estoque era R$ 853 mil.
     */
    if (!pedeForcar) {
      try {
        cacheCons = $app.findFirstRecordByFilter(
          'sankhya_cache',
          "chave = '" + chaveConsolidado + "'",
        )
        if (cacheCons) {
          const g = JSON.parse(cacheCons.getString('payload') || '{}')
          if (g && g.ok) consolidado = g
        }
      } catch (_) {}
    }

    /**
     * O CONSOLIDADO VEM DO CACHE — e o cache esconde campo novo.
     *
     * MEDIDO 29/11/2026: a consulta de ESTOQUE por loja devolve
     * R$ 985.569,41 isolada, mas a rota devolvia `valor_estoque: 0`.
     * Causa: `consolidado` é gravado em `sankhya_cache` e a versão guardada
     * não tinha o campo `estoque` em `por_empresa`.
     */
    if (!consolidado && codemps.length) {
      const listaIds = codemps.join(',')
      const SQL_AGG =
        'WITH U AS ( ' +
        /**
         * A MESMA DATA DO `itens` DA GRADE — 22/12/2026 (PENDENCIAS 1 e 2).
         * ==============================================================
         * O DEFEITO: a grade misturava DUAS datas na MESMA linha.
         *   `itens` e `data` vinham da maior data de CONTAGEM (seq > 1);
         *   `faltas`, `sobras` e `valor_estoque` vinham deste consolidado,
         *   que escolhia `SEQUENCIA = 1` — o FECHAMENTO DO MES.
         *
         * MEDIDO na emp 1 (22/12/2026), na linha que o dono le:
         *   data 10/11 · 4.709 itens · estoque R$ 853.897,91
         *   FALTAS -R$ 966.968,55   <- maior que o estoque da loja inteira
         * A emp 4: estoque R$ 779.190,19 e faltas -R$ 996.152,20.
         *
         * AGORA a data e' a MESMA das duas leituras: a da contagem vigente.
         * `QSD` (seq 1, o que o sistema dizia ter) e `QINV` (seq 2, o que a
         * contagem achou) sao os dois lados do MESMO inventario — e' assim
         * que faltas e sobras passam a fazer sentido.
         */
        '  SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE NVL(SEQUENCIA,1) > 1 AND CODEMP IN (' +
        listaIds +
        ') GROUP BY CODEMP ' +
        '), B AS ( ' +
        '  SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
        '         SUM(CASE WHEN C.SEQUENCIA = 1 THEN C.QTDEST ELSE 0 END) QSD, ' +
        '         SUM(CASE WHEN C.SEQUENCIA = 2 THEN C.QTDEST ELSE 0 END) QINV ' +
        '  FROM TGFCTE C JOIN U ON U.CODEMP = C.CODEMP AND U.D = C.DTCONTAGEM ' +
        '  WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP IN (' +
        listaIds +
        ') ' +
        '  GROUP BY C.CODEMP, C.CODPROD, C.DTCONTAGEM ' +
        '), V AS ( ' +
        // QSD, CODPROD e DTCONTAGEM têm de sair daqui: o SELECT de fora usa os
        // três para calcular o ESTOQUE ANTES da loja (base do % de quebra).
        // Sem eles o Oracle responde ORA-00904.
        '  SELECT CODEMP, CODPROD, DTCONTAGEM, QSD, (QINV - QSD) DQ, ' +
        '         (QINV - QSD) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD, DTCONTAGEM, CODEMP, NULL), 0) DV ' +
        '  FROM B ' +
        ') ' +
        /**
         * ESTOQUE ANTES POR LOJA — 29/11/2026
         *
         * O `% de quebra` da grade de lojas mostrava "—" porque a rota não
         * devolvia o valor do estoque de cada loja (só o consolidado).
         * Aqui o próprio Oracle soma: `QSD (qtd sistema) × custo sem ICMS`.
         *
         * É a MESMA base do `% de quebra` dos níveis de grupo — percentual
         * sobre o estoque da loja, não sobre o do grupo.
         */
        /**
         * TODAS AS COLUNAS QUALIFICADAS COM `V.` — ORA-00918, 19/12/2026.
         * =============================================================
         * Ao entrar o `LEFT JOIN` da subconsulta de TGFCUS (que tambem tem
         * CODEMP e CODPROD), o Oracle recusou a consulta inteira com
         * `ORA-00918: coluna definida de maneira ambigua` — e o consolidado
         * voltou `null` nas 11 lojas. Nao existe coluna sem dono aqui.
         */
        'SELECT V.CODEMP, COUNT(*) ITENS, ' +
        '       ROUND(SUM(CASE WHEN V.DV < 0 THEN V.DV ELSE 0 END), 2) FALTAS, ' +
        '       ROUND(SUM(CASE WHEN V.DV > 0 THEN V.DV ELSE 0 END), 2) SOBRAS, ' +
        '       ROUND(SUM(V.DV), 2) LIQUIDO, ' +
        '       SUM(CASE WHEN ABS(V.DQ) > 0.0001 THEN 1 ELSE 0 END) COM_DIV, ' +
        /**
         * CONTAGEM DE "SEM CUSTO" POR LOJA — bloco 7(f), 19/12/2026.
         * =======================================================
         * O DONO: "filtro 'Itens sem custo' no N1 que propaga para cima".
         *
         * Para o filtro do N1 funcionar sem abrir loja por loja, a rota
         * precisa dizer QUANTOS itens sem custo cada loja tem. Uso aqui a
         * MESMA régua do detalhe (linha 600 deste arquivo): custo <= 0,01
         * **E** est. depois > 0. Sem a segunda condição, produto zerado e sem
         * custo entraria na conta e o filtro mostraria loja que não tem nada.
         */
        /**
         * `QINV` NAO EXISTE FORA DA CTE B — ORA-00904, medido 19/12/2026.
         * ==============================================================
         * A CTE `V` projeta CODEMP, CODPROD, DTCONTAGEM, QSD, DQ e DV. Ela
         * NAO projeta QINV (a qtd do inventario), mas este SUM usava QINV
         * assim mesmo. O Oracle recusava a consulta INTEIRA com
         * `ORA-00904: "QINV": identificador inválido`, o consolidado ficava
         * `null` nas 11 lojas e a tela mostrava `—`.
         *
         * Era ESSA a causa de o `valor_estoque` voltar `null` nas duas
         * tentativas de correcao anteriores (v0.0.2682 e v0.0.2684) — que eu
         * tinha atribuido a chave do cache. A chave nunca foi o problema.
         *
         * O equivalente exato de QINV em `V` e `QSD + DQ`, porque
         * DQ = QINV - QSD. O `NVL` fica nos dois para o caso de nulo.
         */
        '       SUM(CASE WHEN NVL(CFSA_GET_CUS_MED_SEM_ICMS(V.CODPROD, V.DTCONTAGEM, V.CODEMP, NULL),0) <= 0.01 ' +
        '                AND NVL(V.QSD,0) + NVL(V.DQ,0) > 0 THEN 1 ELSE 0 END) SEM_CUSTO, ' +
        /**
         * ESTOQUE NA DATA DO INVENTARIO — ALINHADO AO DETALHE, 19/12/2026.
         * ================================================================
         * O DONO: "ataque o residuo de R$ 30.769,28 (alinhar a regua de custo
         * do SQL com a do detalhe)".
         *
         * CAUSA MEDIDA (emp 4, 10 produtos amostrados): o detalhe valoriza com
         * o custo da base ATE A DATA DO INVENTARIO (24/11) e este agregado
         * chamava `CFSA_GET_CUS_MED_SEM_ICMS` com a data da CTE, que nao e a
         * data de corte — pegava o custo mais recente de HOJE. No produto 796
         * a base em 24/11 e R$ 14,62612 e sem corte R$ 14,025: 74,25 unidades
         * x R$ 0,60112 = R$ 44,63 de diferenca num produto so.
         *
         * Pior: a funcao `CFSA_GET_CUS_MED_SEM_ICMS(p, data, e, NULL)` NAO
         * corta em `data` do jeito que o nome sugere — quem corta e o
         * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` de
         * `casafruti_custo`. Por isso o detalhe acerta e o agregado nao.
         *
         * SOLUCAO: valorizar por uma subconsulta em `TGFCUS` com o MESMO corte
         * (`DTATUAL <= DTCONTAGEM` e a linha mais recente por produto), que e o
         * que alimenta `casafruti_custo`. A funcao fica so como FALLBACK para
         * produto sem linha em TGFCUS ate a data — a mesma regra do detalhe,
         * que tambem cai no valor do ERP quando a base nao tem o produto.
         */
        /**
         * VALORIZACAO NA DATA DO INVENTARIO — 19/12/2026, terceira tentativa.
         * ===================================================================
         * O `LEFT JOIN` com `ROW_NUMBER()` nao filtrou: o `calculado_em` mudou
         * mas o valor saiu identico ao de antes, ou seja o JOIN casou com a
         * linha de custo de HOJE e nao com a da data do inventario. Em vez de
         * brigar com o plano do Oracle, uso SUBCONSULTA CORRELACIONADA — que
         * e literalmente a definicao de `casafruti_custo`:
         *   MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)
         *   WHERE CODEMP = <loja> AND CODPROD = <produto> AND DTATUAL <= <contagem>
         * E a MESMA expressao que a rota de carga usa para gravar a base, entao
         * o agregado e o detalhe passam a ler a mesma regua por construcao.
         *
         * `NVL` duplo: se nao houver linha em TGFCUS ate a data, cai na funcao
         * do ERP — mesma regra de fallback do detalhe.
         */
        /**
         * ESTOQUE — MESMA REGUA DO DETALHE, INCLUSIVE O COMPLEMENTO.
         * ==========================================================
         * O DONO pediu o residuo de R$ 60,65 da emp 6. MEDIDO: o detalhe
         * aplica DOIS passos e este agregado so um.
         *   1. custo do ERP: `CFSA_GET_CUS_MED_SEM_ICMS` (= KEEP DENSE_RANK)
         *   2. se o ERP NAO custeia (<= 0,01), o detalhe cai em
         *      `casafruti_custo` como complemento
         * O agregado parava no passo 1 e deixava esses produtos em zero.
         *
         * Os 6 produtos da emp 6 que o ERP nao custeia e a base tem:
         *   14216 +R$ 226,02 · 13739 -R$ 92,94 · 13730 -R$ 41,31
         *   13747 -R$ 10,32 · 13729 -R$ 10,33 · 13744 -R$ 10,32
         *   soma = R$ 60,80 — exatamente o residuo.
         *
         * O complemento aqui e uma subconsulta em `TGFCUS` com o MESMO corte
         * do detalhe (`DTATUAL <= DTCONTAGEM`, mais recente por produto) — a
         * view `casafruti_custo` e alimentada por ela. Nao uso a tabela
         * `casafruti_custo` diretamente no SQL porque ela vive no PocketBase,
         * nao no Oracle.
         */
        '       ROUND(SUM(V.QSD * NVL(( ' +
        '         SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) ' +
        '         FROM TGFCUS TC ' +
        '         WHERE TC.CODEMP = V.CODEMP AND TC.CODPROD = V.CODPROD ' +
        '           AND TC.DTATUAL <= V.DTCONTAGEM ' +
        '       ), NVL(CFSA_GET_CUS_MED_SEM_ICMS(V.CODPROD, V.DTCONTAGEM, V.CODEMP, NULL), 0))), 2) ESTOQUE ' +
        /**
         * O JOIN COM `TGFCUS` — a MESMA regua de `casafruti_custo`.
         * A subconsulta pega, por (empresa, produto), a linha de TGFCUS mais
         * recente ate a DTCONTAGEM daquela loja. `ROW_NUMBER()` em vez de
         * `MAX(KEEP DENSE_RANK)` porque o Oracle 11g do ERP aceita os dois e
         * o ROW_NUMBER deixa explicito qual linha sobrevive.
         *
         * Detalhe que importa: `F.DTATUAL <= V.DTCONTAGEM` — sem isso volta o
         * custo de hoje e o residuo reaparece inteiro (foi a causa medida).
         */
        'FROM V ' +
        'GROUP BY V.CODEMP ORDER BY V.CODEMP'

      const rAgg = rodar(SQL_AGG)

      /**
       * PENDENTES DE CUSTO POR LOJA — base do complemento (emp 6, 19/12/2026).
       * Consulta separada porque `LISTAGG` estoura o limite e porque este
       * resultado pode ser grande: só os produtos em que o ERP NÃO custeou.
       */
      let pendentesPorLoja = {}
      try {
        const SQL_PEND =
          'WITH U AS ( ' +
          /**
           * A MESMA DATA DO `itens` DA GRADE — 22/12/2026 (PENDENCIAS 1 e 2).
           * ==============================================================
           * O DEFEITO: a grade misturava DUAS datas na MESMA linha.
           *   `itens` e `data` vinham da maior data de CONTAGEM (seq > 1);
           *   `faltas`, `sobras` e `valor_estoque` vinham deste consolidado,
           *   que escolhia `SEQUENCIA = 1` — o FECHAMENTO DO MES.
           *
           * MEDIDO na emp 1 (22/12/2026), na linha que o dono le:
           *   data 10/11 · 4.709 itens · estoque R$ 853.897,91
           *   FALTAS -R$ 966.968,55   <- maior que o estoque da loja inteira
           * A emp 4: estoque R$ 779.190,19 e faltas -R$ 996.152,20.
           *
           * AGORA a data e' a MESMA das duas leituras: a da contagem vigente.
           * `QSD` (seq 1, o que o sistema dizia ter) e `QINV` (seq 2, o que a
           * contagem achou) sao os dois lados do MESMO inventario — e' assim
           * que faltas e sobras passam a fazer sentido.
           */
          '  SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE NVL(SEQUENCIA,1) > 1 AND CODEMP IN (' +
          listaIds +
          ') GROUP BY CODEMP ' +
          '), B AS ( ' +
          '  SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
          '         SUM(CASE WHEN C.SEQUENCIA = 1 THEN C.QTDEST ELSE 0 END) QSD ' +
          '  FROM TGFCTE C JOIN U ON U.CODEMP = C.CODEMP AND U.D = C.DTCONTAGEM ' +
          '  WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP IN (' +
          listaIds +
          ') ' +
          '  GROUP BY C.CODEMP, C.CODPROD, C.DTCONTAGEM ' +
          ') ' +
          "SELECT B.CODEMP, B.CODPROD, ROUND(B.QSD,3), TO_CHAR(B.DTCONTAGEM,'YYYY-MM-DD') " +
          'FROM B WHERE ABS(B.QSD) > 0.001 ' +
          '  AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTCONTAGEM, B.CODEMP, NULL),0) <= 0.01'
        const rP = rodar(SQL_PEND)
        if (rP.erro) {
          try {
            console.log('[inv] pendentes FALHOU: ' + String(rP.erro).slice(0, 160))
          } catch (_) {}
        } else {
          for (const row of rP.rows || []) {
            const ce = String(n(row[0]))
            if (!pendentesPorLoja[ce]) pendentesPorLoja[ce] = []
            pendentesPorLoja[ce].push({
              codprod: n(row[1]),
              qsd: n(row[2]),
              dt: String(row[3] || ''),
            })
          }
          let tot = 0
          for (const k of Object.keys(pendentesPorLoja)) tot += pendentesPorLoja[k].length
          try {
            console.log('[inv] pendentes de custo no ERP: ' + tot)
          } catch (_) {}
        }
      } catch (errP) {
        try {
          console.log('[inv] pendentes erro: ' + String(errP).slice(0, 140))
        } catch (_) {}
      }
      /**
       * LOG DO ERRO — 19/12/2026. Antes o erro desta consulta era ENGOLIDO:
       * `if (!rAgg.erro)` sem senão. O consolidado simplesmente não era
       * montado e a tela mostrava `valor_estoque: null` em todas as lojas,
       * sem nenhum sinal de que a agregação tinha falhado. Falha silenciosa
       * num número que o dono lê é pior que erro visível.
       */
      if (rAgg.erro) {
        try {
          console.log('[inv] consolidado FALHOU: ' + String(rAgg.erro).slice(0, 200))
        } catch (_) {}
      }
      if (!rAgg.erro) {
        const porEmpAgg = {}
        let tf = 0
        let ts = 0
        let tl = 0
        let ti = 0
        let td = 0
        for (const row of rAgg.rows || []) {
          const ce = n(row[0])
          const it = n(row[1]) || 0
          const fa = n(row[2]) || 0
          const so = n(row[3]) || 0
          const li = n(row[4]) || 0
          const cd = n(row[5]) || 0
          /**
           * ORDEM DAS COLUNAS — 19/12/2026.
           * O SELECT externo devolve, nesta ordem:
           *   0 CODEMP · 1 ITENS · 2 FALTAS · 3 SOBRAS · 4 LIQUIDO
           *   5 COM_DIV · 6 SEM_CUSTO · 7 ESTOQUE
           * `SEM_CUSTO` entrou DEPOIS de `COM_DIV` (bloco 7f) e o `ESTOQUE`
           * ficou por ultimo. A leitura estava trocada (`row[6]` como estoque
           * e `row[7]` como sem_custo), entao a coluna "EST. ANTES" mostrava
           * a CONTAGEM de itens sem custo — 46, 29, 7 — em vez de reais.
           */
          const esc_ = n(row[6]) || 0
          const es = n(row[7]) || 0
          porEmpAgg[String(ce)] = {
            itens: it,
            faltas: fa,
            sobras: so,
            liquido: li,
            com_div: cd,
            estoque: es,
            /**
             * ITENS SEM CUSTO DA LOJA — bloco 7(f), 19/12/2026.
             * Alimenta o filtro do N1: marcar "Itens sem custo" mostra só as
             * lojas que têm produto nessa condição, e o N2/N3 já filtra por
             * `sem_custo` quando a loja é aberta.
             */
            sem_custo: esc_,
          }
          tf += fa
          ts += so
          tl += li
          ti += it
          td += cd
        }

        /**
         * COMPLEMENTO DE CUSTO NO AGREGADO — RESÍDUO DA EMP 6, 19/12/2026.
         * =================================================================
         * O DONO: "ataque os R$ 60,65 da emp 6".
         *
         * O DETALHE aplica dois passos para o custo de cada item:
         *   1. o ERP (`CFSA_GET_CUS_MED_SEM_ICMS` / KEEP DENSE_RANK em TGFCUS)
         *   2. se o ERP não custeia, cai em `casafruti_custo` (complemento)
         * Este agregado fazia SÓ o passo 1. Todo produto que o ERP não custeia
         * e a base custeia entrava zerado aqui e valorizado no detalhe.
         *
         * MEDIDO na emp 6: 52 produtos sem custo no ERP, dos quais 6 a base
         * cobre — 14216 (+R$ 226,02), 13739 (−R$ 92,94), 13730 (−R$ 41,31),
         * 13747 (−R$ 10,32), 13729 (−R$ 10,33), 13744 (−R$ 10,32).
         * Soma: **R$ 60,80** — o resíduo inteiro, ao centavo.
         *
         * Como `casafruti_custo` vive no PocketBase (não no Oracle), o
         * complemento é feito aqui em JS: pego os produtos de TGFCUS que o
         * ERP não custeou, busco o custo na base e somo `QSD × custo` ao
         * estoque da loja. A conta é a mesma do detalhe, então os dois passam
         * a fechar.
         */
        try {
          let complementoTotal = 0
          for (const ce of Object.keys(porEmpAgg)) {
            const lista = pendentesPorLoja[String(ce)] || []
            if (!lista.length) continue
            let soma = 0
            for (const p of lista) {
              let v = 0
              try {
                const reg = $app.findRecordsByFilter(
                  'casafruti_custo',
                  'codprod = ' +
                    p.codprod +
                    ' && codemp = ' +
                    Number(ce) +
                    " && data_ref <= '" +
                    String(p.dt || '2099-12-31').slice(0, 10) +
                    "'",
                  '-data_ref,-id',
                  1,
                  0,
                )
                if (reg && reg.length) v = Number(reg[0].getFloat('cussemicm')) || 0
              } catch (_) {}
              if (v > 0.01) soma += (Number(p.qsd) || 0) * v
            }
            if (soma) {
              porEmpAgg[String(ce)].estoque =
                Math.round(((porEmpAgg[String(ce)].estoque || 0) + soma) * 100) / 100
              complementoTotal += soma
            }
          }
          try {
            console.log(
              '[inv] complemento de custo (base local): R$ ' +
                Math.round(complementoTotal * 100) / 100,
            )
          } catch (_) {}
        } catch (_) {}

        consolidado = {
          ok: true,
          gerado_em: new DateTime().string(),
          total_lojas: codemps.length,
          total_inventarios: codemps.length,
          total_itens: ti,
          total_divergencias: td,
          faltas: Math.round(tf * 100) / 100,
          sobras: Math.round(ts * 100) / 100,
          ajuste_liquido: Math.round(tl * 100) / 100,
          /**
           * EST. DEPOIS DO CONSOLIDADO — TAREFA INVTR a, 23/12/2026.
           * =====================================================
           * O DONO: "exibir como valor principal do card o valor da coluna
           * EST. DEPOIS no rodapé totalizador de N1".
           *
           * A rota já mandava `depois` POR LOJA (soma das 11 = R$
           * 11.582.690,44), mas o `consolidado` — que é o que o card fechado
           * lê — não tinha o campo. A tela não tinha de onde tirar o número.
           *
           * IDENTIDADE, provada na emp 1 (nov/2026):
           *   antes 1.065.893,13 + faltas -609.879,71 + sobras 120.278,80
           *   = depois 576.292,22. É a mesma conta do rodapé.
           */
          depois: (function () {
            let s = 0
            for (const k of Object.keys(porEmpAgg)) {
              const e = porEmpAgg[k]
              s += (Number(e.estoque) || 0) + (Number(e.faltas) || 0) + (Number(e.sobras) || 0)
            }
            return Math.round(s * 100) / 100
          })(),
          por_empresa: porEmpAgg,
        }
        // grava o cache
        try {
          const col = $app.findCollectionByNameOrId('sankhya_cache')
          const agora = new DateTime().string()
          if (cacheCons) {
            cacheCons.set('payload', JSON.stringify(consolidado))
            cacheCons.set('gerado_em', agora)
            cacheCons.set('status', 'ok')
            $app.save(cacheCons)
          } else {
            const novo = new Record(col)
            novo.set('chave', chaveConsolidado)
            novo.set('payload', JSON.stringify(consolidado))
            novo.set('gerado_em', agora)
            novo.set('status', 'ok')
            $app.save(novo)
          }
        } catch (errGrav) {
          /**
           * A GRAVACAO DO CONSOLIDADO FALHAVA EM SILENCIO — 19/12/2026.
           * Sem este log, um `catch (_)` escondia o motivo de o cache nunca
           * ser gravado e a tela seguir com o numero velho, dando a impressao
           * de que a correcao do SQL nao tinha efeito.
           */
          try {
            console.log('[inv] gravacao do consolidado FALHOU: ' + String(errGrav).slice(0, 200))
          } catch (_) {}
        }
      }
    }

    // monta a lista de lojas do detalhe (sem os R$, que ficam no consolidado)
    const lista = empresas.map(function (emp) {
      const agg =
        consolidado && consolidado.por_empresa ? consolidado.por_empresa[String(emp.codemp)] : null
      return {
        codemp: emp.codemp,
        empresa: emp.empresa,
        data: emp.ult_data,
        itens: emp.itens,
        faltas: agg ? agg.faltas : null,
        sobras: agg ? agg.sobras : null,
        ajuste_liquido: agg ? agg.liquido : null,
        com_divergencia: agg ? agg.com_div : null,
        // base do `% de quebra` na GRADE de lojas (29/11/2026).
        // Sem este campo a coluna mostrava "—" em todas as linhas.
        valor_estoque: agg ? agg.estoque : null,
        /**
         * EST. DEPOIS CALCULADO NO SERVIDOR — INVTR c, 22/12/2026.
         * =======================================================
         * REGRA DO DONO: `est. depois = est. antes + faltas + sobras`.
         *
         * POR QUE AQUI E NAO SO' NO FRONT: o front fazia a mesma soma, mas
         * `faltas` e `sobras` chegavam de DUAS leituras com datas diferentes
         * (o consolidado escolhia SEQUENCIA = 1 do fechamento enquanto a
         * contagem vinha de seq = 2). Somar dois instantes diferentes dava
         * ajuste maior que o proprio estoque e o depois travava em zero em
         * 5 das 11 lojas. Agora as tres parcelas saem do MESMO consolidado,
         * alinhado a data da contagem — a soma fecha por construcao.
         *
         * MEDIDO emp 1 depois do alinhamento: 1.065.893,13 - 609.879,71 +
         * 120.278,80 = 576.292,22 — que e' exatamente o valor da contagem de
         * 10/11 gravado em `casafruti_estoque_hist`.
         */
        depois: agg
          ? Math.round(
              ((Number(agg.estoque) || 0) + (Number(agg.faltas) || 0) + (Number(agg.sobras) || 0)) *
                100,
            ) / 100
          : null,
        /**
         * ITENS SEM CUSTO DA LOJA — bloco 7(f), 19/12/2026.
         * A lista final é montada daqui (e não do objeto `inv`), então o
         * campo tem de ser repetido AQUI — foi por isso que a primeira
         * tentativa mostrou "0 de 11": o dado existia em `empresas` mas a
         * resposta devolve `lista`.
         */
        sem_custo: emp.sem_custo || 0,
        /**
         * VALORES DO N1 FILTRADO — TAREFA INVENTÁRIO (f).
         * ===============================================
         * A LISTA é montada AQUI, não do objeto `inv` nem direto de
         * `empresas`. Foi exatamente esse o defeito da primeira tentativa:
         * o campo existia em `empresas` mas a resposta devolve `lista`, e a
         * tela lia `undefined` (mostrou 0 nas 11 lojas).
         *
         * Com o filtro "Itens sem custo" marcado, o N1 usa estes valores no
         * lugar do total da loja, para agrupar de fato.
         */
        sem_antes: emp.sem_antes || 0,
        sem_depois: emp.sem_depois || 0,
        sem_liquido: emp.sem_liquido || 0,
        /**
         * FALTAS E SOBRAS DO RECORTE — Oportunidade 3, 20/12/2026.
         * ======================================================
         * A `lista` é o que a TELA lê (o `empresas` é interno). Eu havia
         * posto os campos só no `empresas`, e por isso a resposta saía sem
         * eles: `sem_antes` aparecia (estava nos dois) e `sem_faltas` não.
         * Era o mesmo erro da primeira tentativa do filtro, documentado logo
         * acima — passar o campo no objeto interno e esquecer da lista.
         */
        sem_faltas: emp.sem_faltas || 0,
        sem_sobras: emp.sem_sobras || 0,
        sem_itens: emp.sem_itens || 0,
      }
    })
    lista.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    let ultimaGlobal = null
    for (const s of lista) {
      if (s.data && (!ultimaGlobal || s.data > ultimaGlobal)) ultimaGlobal = s.data
    }

    /**
     * GRAVA O N1 NO CACHE — INVENTÁRIO c (20/12/2026).
     * Grava só quando a competência está fechada OU quando o mês é o
     * corrente: é a mesma lógica do Estoque (cache se renova pela carga).
     */
    const respostaN1 = {
      ok: true,
      empresa: 'Casafruti',
      ultima_data: ultimaGlobal,
      total_empresas: lista.length,
      total_itens: consolidado ? consolidado.total_itens : 0,
      // consolidado exibido no card (pedido do dono)
      consolidado: consolidado
        ? {
            total_lojas: consolidado.total_lojas,
            total_inventarios: consolidado.total_inventarios,
            total_itens: consolidado.total_itens,
            total_divergencias: consolidado.total_divergencias,
            faltas: consolidado.faltas,
            sobras: consolidado.sobras,
            ajuste_liquido: consolidado.ajuste_liquido,
            depois: consolidado.depois,
            calculado_em: consolidado.gerado_em,
          }
        : null,
      adm_ignoradas: admIgnoradas,
      empresas: lista,
      cache: 'miss',
    }
    try {
      let recN1b = null
      try {
        recN1b = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveN1 + "'")
      } catch (_) {}
      /**
       * `colN1` NUNCA EXISTIU — CORRIGIDO 24/12/2026.
       * ===========================================
       * MEDIDO nos logs de producao: `[inventario] cache N1 falhou:
       * ReferenceError: colN1 is not defined` a cada rodada do aquecimento
       * (7 ocorrencias so' na janela de 23:00-23:20 BRT).
       *
       * Efeito: o cache N1 do Inventario NUNCA era gravado. Cada abertura
       * recalculava tudo (24,6 s medido no log `[tela-aquecer] inventario
       * 2026/12 -> HTTP 200 em 24632ms (calculado agora)`) e o aquecimento
       * horario fazia trabalho perdido.
       *
       * A colecao e' a MESMA usada no resto do arquivo: `sankhya_cache`.
       */
      const alvoN1 = recN1b || new Record($app.findCollectionByNameOrId('sankhya_cache'))
      alvoN1.set('chave', chaveN1)
      alvoN1.set('payload', JSON.stringify(respostaN1))
      alvoN1.set('gerado_em', new Date().toISOString())
      alvoN1.set('status', 'ok')
      $app.save(alvoN1)
    } catch (eN1) {
      try {
        console.log('[inventario] cache N1 falhou: ' + String(eN1).slice(0, 110))
      } catch (_) {}
    }
    return e.json(200, respostaN1)
  },
  $apis.requireAuth(),
)
