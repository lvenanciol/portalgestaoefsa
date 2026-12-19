// ============================================================================
// CASAFRUTI — ÁRVORE DE GRUPOS (pai + filhos numa só consulta) (reenvio 30/11, ticket 843383)
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&tipo=faturamento
//
// MEDIÇÃO 28/11/2026 — POR QUE ESTE ARQUIVO TEM NOME NOVO
//
// O arquivo anterior (`casafruti_grupos_arvore.js`) foi alterado várias vezes,
// o publish retornou sucesso, e a produção CONTINUOU servindo o payload
// antigo — reconhecido pelas chaves `nivel` e `pai`, que não existem na versão
// nova. Testado com `tipo=cupons`, que nunca teve cache, e também veio antigo:
// não era cache de dados.
//
// Hipótese em teste: o deploy cria hook novo mas não ATUALIZA hook existente.
// Renomear o arquivo (mantendo a mesma rota) força o caminho de "criação".
//
// SE ESTE ARQUIVO SUBIR, a resposta trará a chave `filhos` e NÃO trará
// `nivel`/`pai`. Se continuar vindo sem `filhos`, a hipótese cai e o problema
// é o deploy de hooks em geral (ver artifacts/chamado-skip-hooks.md).
//
// MUDANÇA DE ARQUITETURA
// ANTES: duas chamadas — `nivel=pai` para abrir e `nivel=filho&pai=X` a cada
// subgrupo, custando ~40-90 s por clique. Era a lentidão que o dono reportou.
// AGORA: UMA consulta agrega no nível de SUBGRUPO (todos de uma vez) e o mesmo
// resultado serve os dois níveis:
//   · `grupos`  → os pais, somando os filhos de cada um
//   · `filhos`  → mapa { codigo_do_pai: [subgrupos…] }
// Descer para o subgrupo passa a ser instantâneo, sem tocar no backend.
//
// REGRAS CONFERIDAS CONTRA AS SQLs OFICIAIS DO ERP:
//  · TOPs: CODTIPOPER IN (1101, 1154, 1156)
//  · Valor: SUM(ITE.VLRTOT) − SUM(ITE.VLRDESC)  (= SUM(CAB.VLRNOTA))
//  · Participação: valor do grupo ÷ total da lista × 100
//  · Custo (CMV): AVG(TGFCUS.CUSMED) — o CFSA por linha custa ~24 s POR
//    EMPRESA e estoura o tempo da rota; o caminho para o custo exato é o cron,
//    que neste backend não registra (ver chamado).
//
// CACHE: chave por (ano, mês, tipo). UM registro serve a árvore inteira.
// Só grava quando há linha — resultado vazio é sintoma de falha, não de
// ausência de dado (isso já travou a tela uma vez).
// O campo `payload` pode ser json (objeto) ou texto: leio e gravo os dois.
// ============================================================================

routerAdd(
  'GET',
  // CAMINHO PRÓPRIO (28/11/2026) — este arquivo é NOVO e o deploy deste
  // backend não registra arquivo novo (ver artifacts/chamado-skip-hooks.md).
  // Quem responde `/grupos-arvore` é o `casafruti_grupos_arvore.js`, que já
  // existia. Aqui a rota fica em `-v2` só para não conflitar no build.
  '/backend/v1/casafruti/grupos-arvore-v2',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()
    /**
     * SEGURANÇA 2026 — `forcar=1` ignora o cache e dispara a consulta longa ao
     * ERP. Só o grupo Admin (ou superusuário) pode forçar; para os demais o
     * parâmetro é ignorado e a rota segue pelo cache, como sem o parâmetro.
     * Se a checagem de grupo falhar, nega o forçamento (não trava a rota).
     */
    let forcar = false
    if (String(q.forcar || '') === '1') {
      let ehAdminForcar = e.hasSuperuserAuth()
      if (!ehAdminForcar) {
        try {
          const gid = auth.getString('grupo_id')
          if (gid) {
            const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
              gid: gid,
            })
            if (grupos && grupos.length)
              ehAdminForcar = String(grupos[0].getString('nome')).trim() === 'Admin'
          }
        } catch (_) {}
      }
      forcar = ehAdminForcar
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMes + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    const chave = 'casafruti_arv3_' + ano + '_' + mes + '_' + tipo + '_' + (empFiltro || 'todas')

    if (!forcar) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          let g = {}
          try {
            const bruto = rec.get('payload')
            if (bruto && typeof bruto === 'object') g = bruto
            else g = JSON.parse(rec.getString('payload') || '{}')
          } catch (_) {}
          /**
           * BUG CORRIGIDO 28/11/2026 — o cache era GRAVADO e NUNCA LIDO.
           *
           * Duas causas somadas neste bloco:
           *
           * 1) EXIGÊNCIA IMPOSSÍVEL. A condição pedia `g.filhos`, mas o
           *    payload do nível FILHO devolve `grupos` (sem `filhos`, que só
           *    existe no nível PAI). Resultado: para subgrupo o cache era
           *    sempre rejeitado, mesmo estando completo e válido em
           *    sankhya_cache.
           *
           * 2) DATA INVÁLIDA. `new DateTime().string()` grava
           *    "2026-11-28 22:59:59.923Z" — com ESPAÇO. No motor JS do
           *    PocketBase (Goja), `new Date()` com esse formato devolve
           *    Invalid Date → getTime() = NaN → `NaN < 720` é FALSE → o cache
           *    era descartado em silêncio, sempre.
           *
           * MEDIDO antes: subgrupo de HORTIFRUTI com 6 grupos gravados em
           * cache e, mesmo assim, 62-70 s de consulta a cada clique.
           */
          if (g && g.ok && (g.grupos || []).length) {
            let idadeMin = NaN
            try {
              const s = String(rec.getString('gerado_em') || '').replace(' ', 'T')
              const ms = new Date(s).getTime()
              if (!isNaN(ms)) idadeMin = (Date.now() - ms) / 60000
            } catch (_) {}
            const velho = !isNaN(idadeMin) && idadeMin >= 720
            if (!velho) {
              g.cache = { hit: true, idade_min: isNaN(idadeMin) ? null : Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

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
      return e.json(400, {
        ok: false,
        erro: 'X-Token da Casafruti não configurado (Integrações → Sankhya → aba CASAFRUTI).',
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
          timeout: 178,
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
    const round2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const varPct = function (atual, anterior) {
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    const caseJanela =
      ' CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1' +
      '      WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2' +
      '      WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END '

    const SQL =
      (precisoCusto
        ? 'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) '
        : '') +
      'SELECT CODFILHO, NOMEFILHO, CODPAI, NOMEPAI, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END),2) MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END),2) AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END),2) MA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END),2) CUSTO_MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END),2) CUSTO_AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END),2) CUSTO_MA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END),2) QTD_MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END),2) QTD_AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END),2) QTD_MA, ' +
      '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
      '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
      '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
      'FROM ( ' +
      '  SELECT NVL(GRU.CODGRUPOPROD, -1) CODFILHO, ' +
      "         NVL(GRU.DESCRGRUPOPROD, '(sem grupo)') NOMEFILHO, " +
      '         NVL(GRUPAI.CODGRUPOPROD, -1) CODPAI, ' +
      "         NVL(GRUPAI.DESCRGRUPOPROD, '(sem grupo)') NOMEPAI, " +
      caseJanela +
      ' JANELA, ' +
      '    SUM(ITE.VLRTOT - NVL(ITE.VLRDESC,0)) FAT, ' +
      (precisoCusto ? '    SUM(ITE.QTDNEG * NVL(K.CUSMED,0)) CUSTO, ' : '    0 CUSTO, ') +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      (precisoCusto ? '  LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' : '') +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) " +
      '    AND CAB.DTNEG >= ' +
      iniAA +
      '    AND CAB.DTNEG < ' +
      fim +
      filtroEmp +
      '  GROUP BY NVL(GRU.CODGRUPOPROD, -1), ' +
      "           NVL(GRU.DESCRGRUPOPROD, '(sem grupo)'), " +
      '           NVL(GRUPAI.CODGRUPOPROD, -1), ' +
      "           NVL(GRUPAI.DESCRGRUPOPROD, '(sem grupo)'), " +
      caseJanela +
      ' ) WHERE JANELA IS NOT NULL ' +
      'GROUP BY CODFILHO, NOMEFILHO, CODPAI, NOMEPAI ' +
      'ORDER BY MES DESC NULLS LAST'

    const r = rodar(SQL)
    if (r.erro) return e.json(502, { ok: false, erro: 'arvore: ' + r.erro })

    const metricas = function (row, off) {
      return {
        fat_mes: n(row[off]) || 0,
        fat_aa: n(row[off + 1]) || 0,
        fat_ma: n(row[off + 2]) || 0,
        custo_mes: n(row[off + 3]) || 0,
        custo_aa: n(row[off + 4]) || 0,
        custo_ma: n(row[off + 5]) || 0,
        qtd_mes: n(row[off + 6]) || 0,
        qtd_aa: n(row[off + 7]) || 0,
        qtd_ma: n(row[off + 8]) || 0,
        cup_mes: n(row[off + 9]) || 0,
        cup_aa: n(row[off + 10]) || 0,
        cup_ma: n(row[off + 11]) || 0,
      }
    }

    const saida = function (cod, nome, a) {
      const cmvMes = a.fat_mes ? (a.custo_mes / a.fat_mes) * 100 : null
      const cmvAA = a.fat_aa ? (a.custo_aa / a.fat_aa) * 100 : null
      const cmvMA = a.fat_ma ? (a.custo_ma / a.fat_ma) * 100 : null
      const prMes = a.qtd_mes ? a.fat_mes / a.qtd_mes : null
      const prAA = a.qtd_aa ? a.fat_aa / a.qtd_aa : null
      const prMA = a.qtd_ma ? a.fat_ma / a.qtd_ma : null
      const tkMes = a.cup_mes ? a.fat_mes / a.cup_mes : null
      const tkAA = a.cup_aa ? a.fat_aa / a.cup_aa : null
      const tkMA = a.cup_ma ? a.fat_ma / a.cup_ma : null
      return {
        codgrupo: cod,
        grupo: nome,
        faturamento_mes: round2(a.fat_mes),
        faturamento_aa: round2(a.fat_aa),
        faturamento_ma: round2(a.fat_ma),
        var_aa: varPct(a.fat_mes, a.fat_aa),
        var_ma: varPct(a.fat_mes, a.fat_ma),
        cmv_mes: round2(cmvMes),
        cmv_aa: round2(cmvAA),
        cmv_ma: round2(cmvMA),
        cmv_var_aa: varPct(cmvMes, cmvAA),
        cmv_var_ma: varPct(cmvMes, cmvMA),
        cupons_mes: a.cup_mes,
        cupons_aa: a.cup_aa,
        cupons_ma: a.cup_ma,
        cupons_var_aa: varPct(a.cup_mes, a.cup_aa),
        cupons_var_ma: varPct(a.cup_mes, a.cup_ma),
        ticket_mes: round2(tkMes),
        ticket_aa: round2(tkAA),
        ticket_ma: round2(tkMA),
        ticket_var_aa: varPct(tkMes, tkAA),
        ticket_var_ma: varPct(tkMes, tkMA),
        preco_mes: round2(prMes),
        preco_aa: round2(prAA),
        preco_ma: round2(prMA),
        preco_var_aa: varPct(prMes, prAA),
        preco_var_ma: varPct(prMes, prMA),
        qtd_mes: round2(a.qtd_mes),
        qtd_aa: round2(a.qtd_aa),
        qtd_ma: round2(a.qtd_ma),
      }
    }

    const acum = function (a, b) {
      a.fat_mes += b.fat_mes
      a.fat_aa += b.fat_aa
      a.fat_ma += b.fat_ma
      a.custo_mes += b.custo_mes
      a.custo_aa += b.custo_aa
      a.custo_ma += b.custo_ma
      a.qtd_mes += b.qtd_mes
      a.qtd_aa += b.qtd_aa
      a.qtd_ma += b.qtd_ma
      a.cup_mes += b.cup_mes
      a.cup_aa += b.cup_aa
      a.cup_ma += b.cup_ma
      return a
    }
    const zero = function () {
      return {
        fat_mes: 0,
        fat_aa: 0,
        fat_ma: 0,
        custo_mes: 0,
        custo_aa: 0,
        custo_ma: 0,
        qtd_mes: 0,
        qtd_aa: 0,
        qtd_ma: 0,
        cup_mes: 0,
        cup_aa: 0,
        cup_ma: 0,
      }
    }

    const mapaPai = {}
    const ordemPai = []
    for (const row of r.rows || []) {
      const codFilho = n(row[0])
      const nomeFilho = row[1] ? String(row[1]) : '(sem grupo)'
      const codPai = n(row[2])
      const nomePai = row[3] ? String(row[3]) : '(sem grupo)'
      const m = metricas(row, 4)
      const kPai = String(codPai)

      if (!mapaPai[kPai]) {
        mapaPai[kPai] = { codgrupo: codPai, nome: nomePai, filhos: [], acc: zero() }
        ordemPai.push(kPai)
      }
      mapaPai[kPai].filhos.push({ codgrupo: codFilho, nome: nomeFilho, acc: m })
      acum(mapaPai[kPai].acc, m)
    }

    const grupos = []
    let totalMes = 0
    for (const kPai of ordemPai) {
      const p = mapaPai[kPai]
      const g = saida(p.codgrupo, p.nome, p.acc)
      totalMes += p.acc.fat_mes
      grupos.push(g)
    }
    for (const g of grupos) {
      g.partic_mes = totalMes ? round2(((g.faturamento_mes || 0) / totalMes) * 100) : null
    }
    grupos.sort(function (a, b) {
      return (b.faturamento_mes || 0) - (a.faturamento_mes || 0)
    })

    const filhos = {}
    for (const kPai of ordemPai) {
      const p = mapaPai[kPai]
      const lista = p.filhos.map(function (f) {
        return saida(f.codgrupo, f.nome, f.acc)
      })
      lista.sort(function (a, b) {
        return (b.faturamento_mes || 0) - (a.faturamento_mes || 0)
      })
      filhos[kPai] = lista
    }

    const out = {
      ok: true,
      empresa: 'Casafruti',
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: grupos.length,
      total_faturamento: round2(totalMes),
      grupos: grupos,
      filhos: filhos,
      fonte: 'TGFCAB + TGFITE · TOPs 1101/1154/1156 · VLRTOT−VLRDESC',
      cache: { hit: false },
    }

    if (grupos.length) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        } catch (_) {}
        const valorPayload = (() => {
          try {
            const f = col.fields.getByName('payload')
            if (f && f.type === 'json') return out
          } catch (_) {}
          return JSON.stringify(out)
        })()
        if (rec) {
          rec.set('payload', valorPayload)
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chave)
          novo.set('payload', valorPayload)
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (errC) {
        try {
          console.log('[arvore] cache: ' + String(errC).slice(0, 120))
        } catch (_) {}
      }
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
