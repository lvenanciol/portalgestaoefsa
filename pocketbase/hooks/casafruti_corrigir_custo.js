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
    const emp = parseInt(String(q.empresa || ''), 10)
    if (!/^\d+$/.test(String(emp))) return e.json(400, { ok: false, erro: 'Informe empresa.' })
    const meses = Math.min(24, Math.max(1, parseInt(String(q.meses || '3'), 10) || 3))
    const periodo = String(ano) + String(mes).padStart(2, '0')

    /**
     * NOMES DAS EMPRESAS — a tela mostra o nome, nao o codigo.
     * Mesma tabela da rota `sem-custo-itens` e do painel.
     */
    const NOMES = {
      1: 'CASAFRUTI',
      3: 'LOJA 3',
      4: 'LOJA 4',
      6: 'LOJA 6',
      7: 'RECREIO',
      8: 'LOJA 8',
      9: 'LOJA 9',
      10: 'ARARUAMA',
      11: 'CD',
      12: 'LOJA 12',
      13: 'LOJA 13',
      14: 'CONDE DE BONFIM',
    }
    const nomeEmp = function (c) {
      return NOMES[Number(c)] || 'EMPRESA ' + String(c)
    }

    /** 1) candidatos: produto x empresa com custo <= 0,01 e venda > 0 */
    const cands = []
    try {
      let off = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + emp + ' && custo <= 0.01 && fat > 0',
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
    const semCusto = []
    for (const c of cands) {
      let real
      try {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + c.codprod + ' && codemp = ' + emp,
          '-data_ref',
          1,
          0,
        )
        if (rs && rs.length) real = rs[0].getFloat('cussemicm')
      } catch (_) {}
      if (real !== undefined && Number(real) > 0.01) continue
      semCusto.push({ codprod: c.codprod, produto: c.produto, custo_atual: real || 0 })
    }

    if (!semCusto.length) {
      return e.json(200, {
        ok: true,
        empresa: emp,
        empresa_nome: nomeEmp(emp),
        periodo: periodo,
        itens: [],
        gerado_em: new Date().toISOString(),
      })
    }

    /** 3) data da ULTIMA VENDA naquela empresa — é a DTATUAL do lancamento */
    const ultimaVenda = {}
    try {
      const lista = semCusto.map(function (x) {
        return String(x.codprod)
      })
      for (let i = 0; i < lista.length; i += 200) {
        const bloco = lista.slice(i, i + 200)
        const r = (function (sql) {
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
            String(emp) +
            ' AND ITE.CODPROD IN (' +
            bloco.join(',') +
            ') GROUP BY ITE.CODPROD',
        )
        for (const row of r) {
          if (row[1]) ultimaVenda[String(Number(row[0]))] = String(row[1])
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
    const cd = {}
    const freq = {}
    try {
      const lista = semCusto.map(function (x) {
        return String(x.codprod)
      })
      const EMP_CD = 11
      for (let i = 0; i < lista.length; i += 200) {
        const bloco = lista.slice(i, i + 200)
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
            bloco.join(',') +
            ') GROUP BY ITE.CODPROD'
          )
        }
        const ler = function (sql) {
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
        for (const row of ler(sqlE([EMP_CD], 0))) {
          cd[String(Number(row[0]))] = Number(row[1]) || 0
        }
        for (const row of ler(sqlE([1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14], emp))) {
          freq[String(Number(row[0]))] = Number(row[1]) || 0
        }
      }
    } catch (_cf) {
      try {
        console.log('[corrigir] custo cd/freq falhou: ' + String(_cf).slice(0, 110))
      } catch (_) {}
    }

    /** 5) já existe override pendente para alguma linha? mostra o valor */
    const jaCorrigido = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo_override',
          'codemp = ' + emp,
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) {
          jaCorrigido[String(r.getInt('codprod'))] = {
            custo: r.getFloat('custo_novo'),
            status: r.getString('status'),
            origem: r.getString('origem'),
          }
        }
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (_) {}

    const itens = []
    for (const s of semCusto) {
      const k = String(s.codprod)
      itens.push({
        codprod: s.codprod,
        produto: s.produto,
        empresa: emp,
        empresa_nome: nomeEmp(emp),
        data_ultima_venda: ultimaVenda[k] || null,
        custo_atual: Math.round(Number(s.custo_atual) * 10000) / 10000,
        custo_cd: cd[k] === undefined ? null : Math.round(Number(cd[k]) * 10000) / 10000,
        custo_frequente: freq[k] === undefined ? null : Math.round(Number(freq[k]) * 10000) / 10000,
        override: jaCorrigido[k] || null,
      })
    }

    return e.json(200, {
      ok: true,
      empresa: emp,
      empresa_nome: nomeEmp(emp),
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
