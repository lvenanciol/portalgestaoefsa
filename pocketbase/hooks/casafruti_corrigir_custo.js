/**
 * CORRIGIR CUSTO — TAREFA CFAT b, 25/12/2026
 * ==========================================
 * O DONO:
 *   "Criar botao 'Corrigir custo' a direita do botao 'colunas' que, ao
 *    clique, deve exibir tabela com cod. Produto, descricao do produto, nome
 *    da empresa sem custo, data da ultima venda, custo med. atual, custo cd,
 *    custo frequente, custo corrigido (dropdown com 'custo cd: valor' e
 *    'custo frequente: valor')."
 *
 *   "Ao definir o novo custo, o app PGE deve atualizar imediatamente por meio
 *    da API Sankhya Casafruti na TGFCUS.CUSSEMICM e TGFCUS.CUSREP ... Caso
 *    nao exista na tgfcus a chave data/empresa/produto, inserir novo
 *    registro."
 *
 * POR QUE A GRAVACAO E' LOCAL (opcao C, acordada com o dono)
 * ---------------------------------------------------------
 * A escrita no Sankhya esta' bloqueada por medicao, nao por suposicao:
 *   1) `DbExplorerSP.executeQuery` recusa DML com CORE_E03690 — "Permitido
 *      apenas a execucao de consultas";
 *   2) a edge do proxy fixa o `serviceName` (toda resposta volta como
 *      DbExplorerSP.executeQuery), entao nao da' para chamar o servico de
 *      escrita do ERP.
 * O caminho para destravar e' a edge do FoldBox ganhar uma operacao de
 * escrita — esta' fora do projeto 67476 e pendente com o dono.
 *
 * ATE' LA': o valor corrigido vive em `casafruti_custo_override` e o PGE o
 * le' com PRIORIDADE sobre `casafruti_custo`. Efeito imediato em todas as
 * telas, zero risco ao ERP, tudo reversivel e com autor.
 *
 * ROTAS
 *   GET  /backend/v1/casafruti/corrigir-custo?ano&mes&empresa&meses
 *        -> linhas candidatas (produto x empresa sem custo)
 *   POST /backend/v1/casafruti/corrigir-custo
 *        -> grava o override { codemp, codprod, data_ref, custo_novo, origem }
 *   GET  /backend/v1/casafruti/custo-override-pendentes
 *        -> lista o que esta' pendente de sincronizacao
 *
 * NOTA DE SCOPING: o JSVM roda cada callback numa VM separada, entao funcao
 * de topo nao existe dentro do handler — cada rota leva a sua copia.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/corrigir-custo',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    /**
     * LISTA DE EMPRESAS — 25/12/2026.
     * =============================
     * O painel "Todos sem custo" abre UMA loja por vez (`empresa=3`) e
     * continua funcionando igual. A grade do N3 com o filtro "Mostrar só
     * produtos sem custo" pode ter VÁRIAS lojas selecionadas no filtro de
     * loja — ali o botão "Corrigir custo" precisa das empresas que estão
     * sem custo para o produto.
     *
     * `empresa=3`      -> uma loja (o caminho antigo, intacto)
     * `empresa=1,3,6`  -> várias (novo)
     *
     * `emp` continua existindo quando há UMA só: é o que a resposta devolve
     * em `empresa` e o que a "custo frequente" usa para excluir a loja
     * aberta.
     */
    const empListaCC = String(q.empresa || '')
      .split(',')
      .map(function (x) {
        return parseInt(x.trim(), 10)
      })
      .filter(function (x) {
        return !isNaN(x) && x > 0
      })
    if (!empListaCC.length) {
      return e.json(400, { ok: false, erro: 'Informe empresa.' })
    }
    /** `emp` = a primeira; usado só no payload de resposta e na custo frequente */
    const emp = empListaCC[0]
    const meses = Math.min(24, Math.max(1, parseInt(String(q.meses || '3'), 10) || 3))
    const periodo = String(ano) + String(mes).padStart(2, '0')

    /**
     * PROGRESSO REAL DO CARREGAMENTO — TAREFA CFAT a, 25/12/2026
     * =========================================================
     * O DONO: "Após clicar no botão 'corrigir custos' e durante o carregamento
     * da tela corrigir custos, exibir barra de progressão real com % de
     * evolução dentro da barra, no padrão das telas que possuem barra de
     * progressão."
     *
     * "REAL" aqui tem um sentido preciso, e é o mesmo que o card Faturamento
     * já usa no Recalcular: cada ETAPA concluída grava seu peso em
     * `sankhya_cache`, na chave `casafruti_cc_prog_<periodo>_<empresas>`, e o
     * front lê essa chave a cada 700 ms. O número que aparece na barra é
     * etapa concluída / total de etapas — não uma animação por tempo.
     *
     * PESOS (o que custa caro é a ida ao ERP, não a leitura local):
     *    5  lendo os candidatos da base
     *   25  confirmando o custo real de cada produto
     *   45  última venda (ERP)
     *   65  custo médio das entradas (ERP)
     *   85  custo do CD e custo frequente (ERP)
     *   95  overrides já gravados
     *  100  pronto
     *
     * Só grava quando o front pede (`&progresso=1`), para não custar nada na
     * abertura normal da tela.
     */
    const chaveProgCC = 'casafruti_cc_prog_' + periodo + '_' + (empListaCC.join('-') || '0')
    const gravaProgCC = function (pct, etapa) {
      if (String(q.progresso || '') !== '1') return
      try {
        const colP = $app.findCollectionByNameOrId('sankhya_cache')
        let recP = null
        try {
          recP = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProgCC })
        } catch (_) {}
        if (!recP) {
          recP = new Record(colP)
          recP.set('chave', chaveProgCC)
        }
        recP.set('payload', JSON.stringify({ pct: pct, etapa: etapa }))
        recP.set('gerado_em', new Date().toISOString())
        $app.save(recP)
      } catch (_) {}
    }
    gravaProgCC(2, 'iniciando…')
    try {
      console.log('[corrigir] progresso ativo=' + (String(q.progresso || '') === '1'))
    } catch (_) {}

    /**
     * NOMES DAS EMPRESAS — a tela mostra o nome, nao o codigo.
     * Mesma tabela da rota `sem-custo-itens` e do painel.
     */
    /**
     * NOME ABREVIADO — item (a) do dono, 25/12/2026:
     * "A coluna 'EMPRESA SEM CUSTO' exibida na tela gerada após clicar em
     *  'corrigir custo' deve exibir o mesmo nome do campo 'ABREVIADO' na tela
     *  'cadastro lojas'".
     *
     * FONTE ÚNICA: coleção `loja_abreviado` (o apelido que o dono digita em
     * Cadastro de Lojas). Sem apelido, cai no nome da coleção
     * `casafruti_loja_tipo` (o mesmo do card Faturamento) e, por último, no
     * nome curto de reserva — nunca no código.
     *
     * ESTE ARQUIVO TINHA O MAPA ANTIGO: mostrava "LOJA 3", "LOJA 8", "LOJA 12"
     * porque foi o primeiro a receber nome de empresa e não acompanhou a
     * correção das outras duas rotas. Era a razão de a coluna continuar com
     * código depois de as outras telas já estarem certas.
     */
    const apelidos = {}
    try {
      const rsAp = $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
        '',
        500,
        0,
      )
      for (const rAp of rsAp || []) {
        apelidos[String(rAp.getInt('codigo'))] = String(rAp.getString('abreviado') || '')
      }
    } catch (_eAp) {
      try {
        console.log('[corrigir] apelidos falhou: ' + String(_eAp).slice(0, 120))
      } catch (_) {}
    }
    const nomesBase = {}
    try {
      const rsNm = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 200, 0)
      for (const rNm of rsNm || []) {
        const no = String(rNm.getString('loja') || '').trim()
        if (no) nomesBase[String(rNm.getInt('codemp'))] = no
      }
    } catch (_) {}
    const mapaReserva = {
      1: 'MARIZ E BARROS',
      3: 'BARRA DA TIJUCA',
      4: 'SIQUEIRA CAMPOS',
      6: 'ITAPARICA',
      7: 'RECREIO',
      8: 'RIO 2',
      9: 'CAMPOS',
      10: 'ARARUAMA',
      11: 'CD RJ',
      12: 'ICARAI',
      13: 'FREGUESIA',
      14: 'BONFIM',
    }
    const nomeEmp = function (c) {
      const k = String(Number(c))
      return apelidos[k] || nomesBase[k] || mapaReserva[Number(c)] || 'EMPRESA ' + k
    }

    /**
     * 1-5) POR EMPRESA — 25/12/2026.
     * ===========================
     * O caminho antigo (uma loja) e o novo (várias lojas, para a grade do N3)
     * fazem exatamente a mesma coisa dentro do laço. `empListaCC` tem 1 item
     * no painel e N na grade — o resultado é a lista de linhas
     * (produto × empresa) sem custo.
     */
    const itens = []
    try {
      console.log('[corrigir] multi v2 empresas=' + empListaCC.join(','))
    } catch (_) {}
    for (const empAtual of empListaCC) {
      /** 1) candidatos: produto x empresa com custo <= 0,01 e venda > 0 */
      gravaProgCC(5, 'lendo os candidatos da base')
      const cands = []
      try {
        let off = 0
        while (off < 20000) {
          const rs = $app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + periodo + "' && codemp = " + empAtual + ' && custo <= 0.01 && fat > 0',
            '+codprod',
            1000,
            off,
          )
          if (!rs || !rs.length) break
          for (const r of rs) {
            cands.push({
              codprod: r.getInt('codprod'),
              produto: r.getString('produto') || '(sem descrição)',
            })
          }
          off += rs.length
          if (rs.length < 1000) break
        }
      } catch (err) {
        return e.json(502, { ok: false, erro: 'leitura: ' + String(err).slice(0, 140) })
      }

      /**
       * 2) confirma o custo em `casafruti_custo` — a metrica pode estar
       * desatualizada e o produto ter custo lancado depois da carga.
       */
      gravaProgCC(25, 'confirmando o custo real')
      const semCusto = []
      for (const c2 of cands) {
        let real
        try {
          const rs2 = $app.findRecordsByFilter(
            'casafruti_custo',
            'codprod = ' + c2.codprod + ' && codemp = ' + empAtual,
            '-data_ref',
            1,
            0,
          )
          if (rs2 && rs2.length) real = rs2[0].getFloat('cussemicm')
        } catch (_) {}
        if (real !== undefined && Number(real) > 0.01) continue
        semCusto.push({ codprod: c2.codprod, produto: c2.produto, custo_atual: real || 0 })
      }
      if (!semCusto.length) continue

      /** 3) data da ULTIMA VENDA naquela empresa — é a DTATUAL do lancamento */
      gravaProgCC(45, 'última venda (ERP)')
      const ultimaVenda = {}
      try {
        const lista2 = semCusto.map(function (x) {
          return String(x.codprod)
        })
        for (let i2 = 0; i2 < lista2.length; i2 += 200) {
          const bloco2 = lista2.slice(i2, i2 + 200)
          const r2 = (function (sql) {
            try {
              const edge = String($secrets.get('PGE_EDGE_URL') || '')
              const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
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
              const res = $http.send({
                url: edge,
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
                body: JSON.stringify({
                  op: 'dbExplorer',
                  empresa: 'casafruti',
                  credenciais: cred,
                  payload: {
                    requestBody: {
                      serviceName: 'DbExplorerSP.executeQuery',
                      requestBody: { sql: sql },
                    },
                  },
                }),
                timeout: 175,
              })
              const dd = res.json || {}
              const rb = (dd.data && dd.data.responseBody) || {}
              return rb.rows || []
            } catch (_) {
              return []
            }
          })(
            ' SELECT ITE.CODPROD, TO_CHAR(MAX(CAB.DTNEG),' +
              "'YYYY-MM-DD'" +
              ') D FROM TGFCAB CAB ' +
              ' JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
              " WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
              ' AND CAB.CODEMP = ' +
              String(empAtual) +
              ' AND ITE.CODPROD IN (' +
              bloco2.join(',') +
              ') GROUP BY ITE.CODPROD',
          )
          for (const row2 of r2) {
            if (row2[1]) ultimaVenda[String(Number(row2[0]))] = String(row2[1])
          }
        }
      } catch (_uv) {
        try {
          console.log('[corrigir] ultima venda falhou: ' + String(_uv).slice(0, 110))
        } catch (_) {}
      }

      /**
       * 4) custo CD e custo frequente — MESMA regua do painel sem custo
       * (AVG(VLRTOT/QTDNEG) das entradas, janela `meses`).
       */
      gravaProgCC(65, 'custo do CD e custo frequente (ERP)')
      const cd = {}
      const freq = {}
      try {
        const lista3 = semCusto.map(function (x) {
          return String(x.codprod)
        })
        const EMP_CD = 11
        for (let i3 = 0; i3 < lista3.length; i3 += 200) {
          const bloco3 = lista3.slice(i3, i3 + 200)
          const sqlE = function (emps, excluir) {
            return (
              ' SELECT ITE.CODPROD, ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA ' +
              ' FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
              " WHERE CAB.TIPMOV = 'C' AND NVL(CAB.CODTIPOPER,0) NOT IN (1500,1502) " +
              ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
              String(meses) +
              ') AND CAB.CODEMP IN (' +
              emps.join(',') +
              ') ' +
              (excluir > 0 ? ' AND CAB.CODEMP <> ' + String(excluir) + ' ' : '') +
              ' AND ITE.QTDNEG > 0 AND ITE.VLRTOT > 0 ' +
              ' AND ITE.CODPROD IN (' +
              bloco3.join(',') +
              ') GROUP BY ITE.CODPROD'
            )
          }
          const ler3 = function (sql) {
            try {
              const edge = String($secrets.get('PGE_EDGE_URL') || '')
              const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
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
              const res = $http.send({
                url: edge,
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
                body: JSON.stringify({
                  op: 'dbExplorer',
                  empresa: 'casafruti',
                  credenciais: cred,
                  payload: {
                    requestBody: {
                      serviceName: 'DbExplorerSP.executeQuery',
                      requestBody: { sql: sql },
                    },
                  },
                }),
                timeout: 175,
              })
              const dd = res.json || {}
              const rb = (dd.data && dd.data.responseBody) || {}
              return rb.rows || []
            } catch (_) {
              return []
            }
          }
          for (const row3 of ler3(sqlE([EMP_CD], 0))) {
            cd[String(Number(row3[0]))] = Number(row3[1]) || 0
          }
          for (const row3 of ler3(sqlE([1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14], empAtual))) {
            freq[String(Number(row3[0]))] = Number(row3[1]) || 0
          }
        }
      } catch (_cf) {
        try {
          console.log('[corrigir] custo cd/freq falhou: ' + String(_cf).slice(0, 110))
        } catch (_) {}
      }

      /** 5) já existe override pendente para alguma linha? mostra o valor */
      gravaProgCC(85, 'lendo as correções já gravadas')
      const jaCorrigido = {}
      try {
        let off5 = 0
        while (off5 < 20000) {
          const rs5 = $app.findRecordsByFilter(
            'casafruti_custo_override',
            'codemp = ' + empAtual,
            '+codprod',
            1000,
            off5,
          )
          if (!rs5 || !rs5.length) break
          for (const r5 of rs5) {
            jaCorrigido[String(r5.getInt('codprod'))] = {
              custo: r5.getFloat('custo_novo'),
              status: r5.getString('status'),
              origem: r5.getString('origem'),
            }
          }
          off5 += rs5.length
          if (rs5.length < 1000) break
        }
      } catch (_) {}

      for (const s of semCusto) {
        const k = String(s.codprod)
        itens.push({
          codprod: s.codprod,
          produto: s.produto,
          empresa: empAtual,
          empresa_nome: nomeEmp(empAtual),
          data_ultima_venda: ultimaVenda[k] || null,
          custo_atual: Math.round(Number(s.custo_atual) * 10000) / 10000,
          custo_cd: cd[k] === undefined ? null : Math.round(Number(cd[k]) * 10000) / 10000,
          custo_frequente:
            freq[k] === undefined ? null : Math.round(Number(freq[k]) * 10000) / 10000,
          override: jaCorrigido[k] || null,
        })
      }
    }

    gravaProgCC(100, 'pronto')
    return e.json(200, {
      ok: true,
      empresa: emp,
      empresa_nome:
        empListaCC.length === 1
          ? nomeEmp(emp)
          : empListaCC
              .map(function (x) {
                return nomeEmp(x)
              })
              .join('; '),
      empresas: empListaCC,
      periodo: periodo,
      meses: meses,
      total: itens.length,
      itens: itens,
      gerado_em: new Date().toISOString(),
    })
  },
  $apis.requireAuth(),
)

/**
 * GRAVA O OVERRIDE — o "definir o novo custo" do dono.
 * Não toca no ERP: cria/atualiza a linha local e deixa `pendente`.
 */
routerAdd(
  'POST',
  '/backend/v1/casafruti/corrigir-custo',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')
    const body = e.requestInfo().body || {}
    const codemp = parseInt(String(body.codemp || ''), 10)
    const codprod = parseInt(String(body.codprod || ''), 10)
    const custo = Number(body.custo_novo)
    const origem = String(body.origem || 'manual')
    const dataRef = String(body.data_ref || '').trim()
    if (!/^\d+$/.test(String(codemp)) || !/^\d+$/.test(String(codprod))) {
      return e.json(400, { ok: false, erro: 'Informe codemp e codprod.' })
    }
    if (!(custo > 0)) return e.json(400, { ok: false, erro: 'Custo tem de ser maior que zero.' })
    if (!dataRef) return e.json(400, { ok: false, erro: 'Informe a data da venda (data_ref).' })

    /**
     * VALOR ANTERIOR — para poder reverter. Lê o custo atual da base antes
     * de gravar; se não houver, fica 0.
     */
    let anterior = 0
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        'codprod = ' + codprod + ' && codemp = ' + codemp,
        '-data_ref',
        1,
        0,
      )
      if (rs && rs.length) anterior = rs[0].getFloat('cussemicm') || 0
    } catch (_) {}

    let reg = null
    try {
      reg = $app.findFirstRecordByFilter(
        'casafruti_custo_override',
        'codemp = ' + codemp + ' && codprod = ' + codprod + " && data_ref = '" + dataRef + "'",
      )
    } catch (_) {}
    const col = $app.findCollectionByNameOrId('casafruti_custo_override')
    const alvo = reg || new Record(col)
    alvo.set('codemp', codemp)
    alvo.set('codprod', codprod)
    alvo.set('produto', String(body.produto || '').slice(0, 200))
    alvo.set('data_ref', dataRef)
    alvo.set('custo_novo', custo)
    alvo.set('origem', ['cd', 'frequente', 'manual'].indexOf(origem) >= 0 ? origem : 'manual')
    alvo.set('valor_anterior', anterior)
    alvo.set('status', 'pendente')
    alvo.set('erro_msg', '')
    alvo.set('criado_por', String(auth.getString('email') || auth.id))
    $app.save(alvo)

    return e.json(200, {
      ok: true,
      id: alvo.id,
      codemp: codemp,
      codprod: codprod,
      data_ref: dataRef,
      custo_novo: custo,
      valor_anterior: anterior,
      status: 'pendente',
      /**
       * Aviso explícito: o valor vale JÁ no PGE, mas ainda NÃO está no Sankhya.
       * A tela mostra isso ao usuário — não escondo o estado.
       */
      aviso: 'Custo gravado no PGE. Sincronização com o Sankhya pendente.',
    })
  },
  $apis.requireAuth(),
)

/** LISTA O QUE ESTÁ PENDENTE — alimenta o botão "Sincronizar" */
routerAdd(
  'GET',
  '/backend/v1/casafruti/custo-override-pendentes',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const out = []
    try {
      let off = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo_override',
          'status = "pendente"',
          '+codemp,codprod',
          500,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) {
          out.push({
            id: r.id,
            codemp: r.getInt('codemp'),
            codprod: r.getInt('codprod'),
            produto: r.getString('produto'),
            data_ref: String(r.get('data_ref') || '').slice(0, 10),
            custo_novo: r.getFloat('custo_novo'),
            valor_anterior: r.getFloat('valor_anterior'),
            origem: r.getString('origem'),
            criado_por: r.getString('criado_por'),
          })
        }
        off += rs.length
        if (rs.length < 500) break
      }
    } catch (err) {
      return e.json(502, { ok: false, erro: String(err).slice(0, 160) })
    }
    return e.json(200, { ok: true, total: out.length, itens: out })
  },
  $apis.requireAuth(),
)
