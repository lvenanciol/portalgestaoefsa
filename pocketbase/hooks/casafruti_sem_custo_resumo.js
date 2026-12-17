/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// PRÉ-AGREGAÇÃO DE "SEM CUSTO" — item (g), 12/12/2026
// ============================================================================
//
// GET  /backend/v1/casafruti/sem-custo-resumo?periodo=202611&recarregar=1
//        → recalcula e devolve o resumo do período
// GET  /backend/v1/casafruti/sem-custo-resumo?periodo=202611
//        → devolve o que já está gravado (ou calcula se estiver vazio)
//
// ---------------------------------------------------------------------------
// POR QUE ISSO EXISTE
// ---------------------------------------------------------------------------
// MEDIDO em 12/12/2026: abrir o card Faturamento custava 7,2 s. Duas varreduras
// de `casafruti_produto_metricas` (54.476 linhas em nov/26) eram 4,4 s disso.
//
// A conta que a tela precisa é simples — "quantos produtos deste grupo estão
// sem custo" — mas era feita produto a produto, a cada clique.
//
// Aqui ela é feita UMA VEZ (na carga/cron) e gravada em
// `casafruti_sem_custo_resumo`. A tela passa a ler ~50 linhas.
//
// ---------------------------------------------------------------------------
// REGRA DO DONO — NÃO REINTERPRETAR
// ---------------------------------------------------------------------------
//   "sem custo" = custo ≤ R$ 0,01   (custo de até um centavo é cadastro
//                                    incompleto e entra no filtro)
//
// O produto conta SEM CUSTO quando o campo `custo` de
// `casafruti_produto_metricas` é ≤ 0,01.
//
// ---------------------------------------------------------------------------
// O QUE É GRAVADO, POR GRUPO E POR SUBGRUPO
// ---------------------------------------------------------------------------
//   qtd_sem_custo          → produtos com custo ≤ 0,01
//   qtd_produtos           → produtos no total do grupo
//   fat_sem_custo          → soma de `fat` desses produtos
//   custo_sem_custo        → soma de `custo` desses produtos
//   qtd_vendida_sem_custo  → soma de `qtd` desses produtos
//
// Cada produto entra em DOIS registros: o do seu grupo (`codgrupai`) e o do seu
// subgrupo (`codgrupo`) — é como a tela consulta nos níveis 1 e 2.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/sem-custo-resumo',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const periodo = String(q.periodo || '').trim()
    const recarregar = String(q.recarregar || '') === '1'

    if (!/^\d{6}$/.test(periodo)) {
      return e.badRequestError('periodo deve ser AAAAMM (ex.: 202611).')
    }

    // ------------------------------------------------------------------
    // 1. TEM RESUMO GRAVADO PARA O PERÍODO?
    // ------------------------------------------------------------------
    function lerResumo() {
      const out = []
      try {
        let off = 0
        while (off < 20000) {
          const lote = $app.findRecordsByFilter(
            'casafruti_sem_custo_resumo',
            "periodo = '" + periodo + "'",
            'nivel,codgrupo',
            1000,
            off,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            out.push({
              nivel: r.getString('nivel'),
              codgrupo: r.getInt('codgrupo'),
              qtd_sem_custo: r.getFloat('qtd_sem_custo') || 0,
              qtd_produtos: r.getFloat('qtd_produtos') || 0,
              fat_sem_custo: r.getFloat('fat_sem_custo') || 0,
              custo_sem_custo: r.getFloat('custo_sem_custo') || 0,
              qtd_vendida_sem_custo: r.getFloat('qtd_vendida_sem_custo') || 0,
            })
          }
          off += lote.length
          if (lote.length < 1000) break
        }
      } catch (err) {
        console.log('[semcusto] leitura falhou: ' + String(err).slice(0, 120))
      }
      return out
    }

    if (!recarregar) {
      const jaTem = lerResumo()
      if (jaTem.length) {
        return e.json(200, {
          ok: true,
          periodo: periodo,
          fonte: 'resumo',
          total: jaTem.length,
          itens: jaTem,
        })
      }
    }

    // ------------------------------------------------------------------
    // 2. CALCULA A PARTIR DE `casafruti_produto_metricas`
    // ------------------------------------------------------------------
    //
    // A varredura usa $http.send paginado — MEDIDO como a via mais rápida
    // neste runtime: `$app.findRecordsByFilter` monta um Record Go por linha
    // e levou 18,7 s contra 2,2 s do HTTP com `fields` enxuto.
    //
    // Ela roda AQUI (carga/cron), não na abertura da tela.
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const urlBase = String($secrets.get('PB_INSTANCE_URL') || '')

    if (!tok || !urlBase) {
      return e.json(500, {
        ok: false,
        erro: 'PB_SUPERUSER_TOKEN / PB_INSTANCE_URL ausentes.',
      })
    }

    const acc = {}
    let linhasLidas = 0
    let erroLeitura = ''

    try {
      let pg = 1
      while (pg <= 80) {
        const resp = $http.send({
          url:
            urlBase +
            '/api/collections/casafruti_produto_metricas/records?perPage=1000&page=' +
            pg +
            '&fields=codgrupai,codgrupo,codprod,custo,fat,qtd&filter=' +
            encodeURIComponent('periodo="' + periodo + '"'),
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 90,
        })
        const itens = (resp.json && resp.json.items) || []
        if (!itens.length) break

        for (const p of itens) {
          linhasLidas++
          const custo = Number(p.custo) || 0
          const kp = String(p.codgrupai)
          const kf = String(p.codgrupo)
          /**
           * REGRA DO DONO (17/12/2026): "se lojas = todas, exibir produtos em
           * que PELO MENOS 1 LOJA tem R$ > 0 e custo médio = 0 ou sem custo".
           *
           * `semCusto` continua olhando a LINHA (produto × loja), porque a
           * pergunta é por loja: aquela loja tem custo zerado E vendeu?
           * O que muda é que ele passa a somar num CONJUNTO de CODPROD, então
           * o mesmo produto em 5 lojas conta UMA vez — antes contava 5 e
           * inflava `qtd_sem_custo`, o que fazia a grade mostrar produto que
           * não satisfaz a regra.
           */
          const semCusto = custo <= 0.01 && (Number(p.fat) || 0) > 0

          // nível PAI (grupo)
          if (kp !== 'null' && kp !== 'undefined' && kp !== '') {
            const chaveP = 'pai|' + kp
            if (!acc[chaveP]) {
              acc[chaveP] = {
                nivel: 'pai',
                codgrupo: Number(kp),
                qtd_sem_custo: 0,
                qtd_produtos: 0,
                fat_sem_custo: 0,
                custo_sem_custo: 0,
                qtd_vendida_sem_custo: 0,
              }
            }
            const gp = acc[chaveP]
            gp.qtd_produtos++
            if (semCusto) {
              /**
               * CONTA PRODUTO DISTINTO — 17/12/2026
               * ==================================
               * `_prodsSemCusto` é um conjunto de CODPROD. O mesmo produto em
               * 3 lojas com custo 0 entra UMA vez (antes entrava 3 e inflava
               * o contador). `qtd_sem_custo` passa a ser o tamanho do
               * conjunto, gravado no fim.
               */
              if (!gp._prodsSemCusto) gp._prodsSemCusto = {}
              gp._prodsSemCusto[String(p.codprod)] = 1
              gp.fat_sem_custo += Number(p.fat) || 0
              gp.custo_sem_custo += custo
              gp.qtd_vendida_sem_custo += Number(p.qtd) || 0
            }
          }

          // nível FILHO (subgrupo)
          if (kf !== 'null' && kf !== 'undefined' && kf !== '') {
            const chaveF = 'filho|' + kf
            if (!acc[chaveF]) {
              acc[chaveF] = {
                nivel: 'filho',
                codgrupo: Number(kf),
                qtd_sem_custo: 0,
                qtd_produtos: 0,
                fat_sem_custo: 0,
                custo_sem_custo: 0,
                qtd_vendida_sem_custo: 0,
              }
            }
            const gf = acc[chaveF]
            gf.qtd_produtos++
            if (semCusto) {
              /* produto distinto também no subgrupo — ver comentário no pai */
              if (!gf._prodsSemCusto) gf._prodsSemCusto = {}
              gf._prodsSemCusto[String(p.codprod)] = 1
              gf.fat_sem_custo += Number(p.fat) || 0
              gf.custo_sem_custo += custo
              gf.qtd_vendida_sem_custo += Number(p.qtd) || 0
            }
          }
        }

        if (itens.length < 1000) break
        pg++
      }
    } catch (err) {
      erroLeitura = String(err).slice(0, 140)
      console.log('[semcusto] varredura falhou: ' + erroLeitura)
    }

    if (erroLeitura && linhasLidas === 0) {
      return e.json(502, { ok: false, erro: 'leitura: ' + erroLeitura })
    }

    // ------------------------------------------------------------------
    // 3. GRAVA (upsert por periodo+nivel+codgrupo)
    // ------------------------------------------------------------------
    const agora = new Date().toISOString()
    let gravados = 0
    let erroGravacao = ''
    const itens = []

    try {
      const col = $app.findCollectionByNameOrId('casafruti_sem_custo_resumo')
      for (const chave of Object.keys(acc)) {
        const v = acc[chave]
        itens.push(v)
        try {
          let reg = null
          try {
            reg = $app.findFirstRecordByFilter(
              'casafruti_sem_custo_resumo',
              "periodo = '" +
                periodo +
                "' && nivel = '" +
                v.nivel +
                "' && codgrupo = " +
                v.codgrupo,
            )
          } catch (_) {}
          if (!reg) {
            reg = new Record(col)
            reg.set('periodo', periodo)
            reg.set('nivel', v.nivel)
            reg.set('codgrupo', v.codgrupo)
          }
          /**
           * `qtd_sem_custo` = TAMANHO DO CONJUNTO de CODPROD — 17/12/2026.
           * Durante a varredura eu acumulo os produtos distintos em
           * `_prodsSemCusto` (ver comentário acima). Aqui converto para o
           * número gravado. Sem isso, o valor sairia 0 e o filtro "sem custo"
           * esconderia tudo no N1 e no N2.
           */
          const nDistintos = v._prodsSemCusto
            ? Object.keys(v._prodsSemCusto).length
            : v.qtd_sem_custo
          reg.set('qtd_sem_custo', nDistintos)
          reg.set('qtd_produtos', v.qtd_produtos)
          reg.set('fat_sem_custo', Math.round(v.fat_sem_custo * 100) / 100)
          reg.set('custo_sem_custo', Math.round(v.custo_sem_custo * 100) / 100)
          reg.set('qtd_vendida_sem_custo', Math.round(v.qtd_vendida_sem_custo * 100) / 100)
          reg.set('atualizado_em', agora)
          $app.save(reg)
          gravados++
        } catch (_g) {}
      }
    } catch (err) {
      erroGravacao = String(err).slice(0, 140)
      console.log('[semcusto] gravação falhou: ' + erroGravacao)
    }

    // ordem estável para o consumidor
    itens.sort(function (a, b) {
      if (a.nivel !== b.nivel) return a.nivel === 'pai' ? -1 : 1
      return a.codgrupo - b.codgrupo
    })

    return e.json(200, {
      ok: true,
      periodo: periodo,
      fonte: 'calculado',
      linhas_lidas: linhasLidas,
      total: itens.length,
      gravados: gravados,
      erro_gravacao: erroGravacao || undefined,
      itens: itens,
    })
  },
  $apis.requireAuth(),
)
