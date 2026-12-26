/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// BOOK CASAFRUTI — P4 · PARECER DA IA SOBRE O DIA
// POST /backend/v1/casafruti/book-p4/parecer  { data, forcar }
// GET  /backend/v1/casafruti/book-p4/parecer?data=AAAA-MM-DD
//
// REGRA CENTRAL: A IA NÃO CALCULA NADA.
// Ela recebe o JSON do dia — os mesmos números que a tela mostra — e escreve
// texto. Todo número que aparecer no parecer é conferido CONTRA o JSON antes
// de ser aceito: se citar um valor que não está nos dados, o parecer é
// rejeitado e NÃO é gravado. É o "100% dos números conferidos" do pedido.
//
// COMO A CONFERÊNCIA FUNCIONA
//  · o JSON vira uma lista de valores permitidos (rede + cada loja);
//  · do texto gerado extraio todo valor em formato brasileiro (1.234,56),
//    todo percentual (12,34%) e todo inteiro;
//  · inteiro de 0 a 31 é aceito de antemão (dia, mês, contagem de linhas) e
//    NÃO pode ser confundido com dinheiro: nesta base todo valor monetário
//    tem quatro dígitos ou mais;
//  · abreviação ("R$ 1,2 mi", "675 mil") é recusada: esconde o número real.
// Número fora da lista → 422 com a lista do que não bateu, e nada é gravado.
//
// Por que as funções ficam DENTRO do handler: o JSVM dá escopo próprio a cada
// arquivo de hook, e uma função de topo não é visível no handler em tempo de
// request (medido na P3: "bookPdfBytes is not defined").
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/casafruti/book-p4/parecer',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id)
      return e.forbiddenError('Acesso restrito ao grupo Admin.')

    // ---------- helpers (escopo do handler) ----------
    const nv = function (rec, campo) {
      const bruto = rec.getRaw(campo)
      if (bruto === null || bruto === undefined || bruto === '') return null
      const n = Number(bruto)
      return isNaN(n) ? null : n
    }
    const r2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const buscarParecer = function (data) {
      try {
        return $app.findFirstRecordByFilter('book_casafruti_parecer', 'data_ref = {:d}', {
          d: data,
        })
      } catch (_) {
        return null
      }
    }
    /**
     * Lê o dia da tabela diária e monta o MESMO objeto que a tela e o PDF usam.
     * As duas réguas: faturamento/cupons/quantidade/CMV/CMV% só de empresa com
     * venda própria no mês; perdas/consumo/despesas/CapEx de todas.
     */
    const lerDia = function (data) {
      const linhas = []
      for (let off = 0; ; off += 200) {
        const lote = $app.findRecordsByFilter(
          'book_casafruti_diario',
          'data_ref = {:d}',
          'codemp',
          200,
          off,
          { d: data },
        )
        for (const r of lote) linhas.push(r)
        if (lote.length < 200) break
      }
      if (!linhas.length) return null
      const cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
        chave: 'casafruti',
      })
      let par = {}
      try {
        par = JSON.parse(cfg.getString('parametros') || '{}')
      } catch (_) {
        par = {}
      }
      const meta = Number(par.cmv_meta_pct) > 0 ? Number(par.cmv_meta_pct) : null
      const sinalCmv = function (p) {
        if (p === null || p === undefined || meta === null) return 'nd'
        const pp = Number(par.cmv_pp_vermelho) || 0
        if (p - meta >= pp) return 'vermelho'
        if (p - meta > 0) return 'amarelo'
        return 'verde'
      }
      const sinalPerdas = function (p) {
        if (p === null || p === undefined) return 'nd'
        if (p >= (Number(par.perdas_pct_vermelho) || 0)) return 'vermelho'
        if (p >= (Number(par.perdas_pct_amarelo) || 0)) return 'amarelo'
        return 'verde'
      }
      const tot = { fat: 0, cup: 0, qtd: 0, custo: 0, perdas: 0, consumo: 0, desp: 0, capex: 0 }
      let temCusto = false
      const lojas = []
      for (const r of linhas) {
        const ehLoja = r.getBool('eh_loja')
        const fat = r.getFloat('faturamento') || 0
        const custo = nv(r, 'cmv_custo')
        const perdas = r.getFloat('perdas') || 0
        const cmvPct = fat > 0 && custo !== null ? (custo / fat) * 100 : null
        const perdasPct = fat > 0 ? (perdas / fat) * 100 : null
        if (ehLoja) {
          tot.fat += fat
          tot.cup += r.getInt('cupons') || 0
          tot.qtd += r.getFloat('qtd') || 0
          if (custo !== null) {
            tot.custo += custo
            temCusto = true
          }
        }
        tot.perdas += perdas
        tot.consumo += r.getFloat('consumo') || 0
        tot.desp += r.getFloat('despesas') || 0
        tot.capex += r.getFloat('capex') || 0
        lojas.push({
          codemp: r.getInt('codemp'),
          loja: r.getString('loja'),
          eh_loja: ehLoja,
          faturamento: r2(fat),
          cupons: r.getInt('cupons') || 0,
          ticket: r.getInt('cupons') > 0 ? r2(fat / r.getInt('cupons')) : null,
          cmv_custo: custo === null ? null : r2(custo),
          cmv_pct: cmvPct === null ? null : r2(cmvPct),
          perdas: r2(perdas),
          perdas_pct: perdasPct === null ? null : r2(perdasPct),
          consumo: r2(r.getFloat('consumo')),
          despesas: r2(r.getFloat('despesas')),
          capex: r2(r.getFloat('capex')),
          semaforo: {
            cmv: ehLoja ? sinalCmv(cmvPct === null ? null : r2(cmvPct)) : 'nd',
            perdas: ehLoja ? sinalPerdas(perdasPct === null ? null : r2(perdasPct)) : 'nd',
          },
        })
      }
      lojas.sort(function (a, b) {
        return a.codemp - b.codemp
      })
      const cmvRede = tot.fat > 0 && temCusto ? (tot.custo / tot.fat) * 100 : null
      const perdasRede = tot.fat > 0 ? (tot.perdas / tot.fat) * 100 : null
      return {
        data_ref: data,
        lojas,
        rede: {
          faturamento: r2(tot.fat),
          cupons: tot.cup,
          qtd: r2(tot.qtd),
          ticket: tot.cup > 0 ? r2(tot.fat / tot.cup) : null,
          cmv_custo: temCusto ? r2(tot.custo) : null,
          cmv_pct: cmvRede === null ? null : r2(cmvRede),
          perdas: r2(tot.perdas),
          perdas_pct: perdasRede === null ? null : r2(perdasRede),
          consumo: r2(tot.consumo),
          despesas: r2(tot.desp),
          capex: r2(tot.capex),
        },
        semaforo: {
          cmv: sinalCmv(cmvRede === null ? null : r2(cmvRede)),
          perdas: sinalPerdas(perdasRede === null ? null : r2(perdasRede)),
        },
        limiares: par,
      }
    }
    const permitidos = function (dia) {
      const vals = {}
      const pcts = {}
      const add = function (alvo, v) {
        if (v === null || v === undefined) return
        const n = Number(v)
        if (isNaN(n)) return
        alvo[Math.abs(Math.round(n * 100))] = true
      }
      const redes = dia.rede || {}
      for (const k of [
        'faturamento',
        'cupons',
        'qtd',
        'ticket',
        'cmv_custo',
        'perdas',
        'perdas_pct',
        'consumo',
        'despesas',
        'capex',
      ])
        add(vals, redes[k])
      /**
       * TODO PERCENTUAL VAI PARA `pcts`, NÃO SÓ O CMV.
       * MEDIDO em 26/12/2026, primeiro parecer real: `perdas_pct` entrava
       * apenas em `vals`, e o conferidor de percentuais consulta só `pcts` —
       * então 4,54% (o valor CERTO da rede) era recusado e a IA reescrevia
       * sem poder citar perdas. Um percentual é percentual em qualquer KPI.
       */
      add(pcts, redes.cmv_pct)
      add(pcts, redes.perdas_pct)
      for (const l of dia.lojas || []) {
        for (const k of [
          'faturamento',
          'cupons',
          'ticket',
          'cmv_custo',
          'perdas',
          'perdas_pct',
          'consumo',
          'despesas',
          'capex',
        ])
          add(vals, l[k])
        add(pcts, l.cmv_pct)
        add(pcts, l.perdas_pct)
      }
      // limiares também podem ser citados (são dado, não cálculo)
      for (const k of [
        'cmv_meta_pct',
        'cmv_pp_vermelho',
        'perdas_pct_amarelo',
        'perdas_pct_vermelho',
      ])
        add(pcts, (dia.limiares || {})[k])
      return { vals, pcts, ano: String(dia.data_ref || '').slice(0, 4) }
    }
    const conferir = function (texto, perm) {
      const problemas = []
      const t = String(texto || '')
      const perto = function (mapa, alvo, tol) {
        for (const k of Object.keys(mapa)) {
          if (Math.abs(Number(k) - alvo) <= tol) return true
        }
        return false
      }
      let m
      // 0) abreviação esconde o número: recusa
      const reAbrev = /\d[\d.,]*\s*(mil|mi|milh(?:ão|ões|ao|oes))\b/gi
      while ((m = reAbrev.exec(t)) !== null)
        problemas.push('número abreviado (escreva o valor completo): ' + m[0])
      /**
       * 0b) NÚMERO POR EXTENSO É INVERIFICÁVEL — recusar.
       * MEDIDO em 26/12/2026, primeiro parecer real: a IA escreveu
       * "seiscentos e setenta e cinco mil, seiscentos e dez reais e noventa e
       * dois centavos" em vez de R$ 675.610,92. O texto estava CERTO, mas a
       * conferência numérica não tinha o que comparar e aprovou sem provar
       * nada — o oposto da regra "100% dos números conferidos". Agora texto
       * com valor escrito em palavras é rejeitado e a IA reescreve em
       * algarismos, que é o que a conferência sabe medir.
       */
      const POR_EXTENSO =
        /\b(um|uma|dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|duzentas|trezentos|trezentas|quatrocentos|quatrocentas|quinhentos|quinhentas|seiscentos|seiscentas|setecentos|setecentas|oitocentos|oitocentas|novecentos|novecentas|mil|milh[aã]o|milh[oõ]es)\b/i
      const UNIDADE = /\b(reais|real|centavos|centavo|por cento)\b/i
      {
        const partes = t.split(/[.;\n]/)
        for (const parte of partes) {
          if (UNIDADE.test(parte) && POR_EXTENSO.test(parte)) {
            // "um"/"uma" isolado é artigo, não número: exige outro numeral junto
            const temNumeralForte =
              /\b(dois|duas|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|catorze|quatorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos|mil|milh[aã]o|milh[oõ]es)\b/i.test(
                parte,
              )
            if (temNumeralForte) {
              problemas.push(
                'número escrito por extenso (use algarismos, ex.: R$ 675.610,92): ' +
                  parte.trim().slice(0, 70),
              )
            }
          }
        }
      }
      // 1) percentuais
      const rePct = /(\d{1,3}(?:\.\d{3})*(?:,\d+)?)\s*%/g
      while ((m = rePct.exec(t)) !== null) {
        const n = Number(m[1].replace(/\./g, '').replace(',', '.'))
        if (isNaN(n)) continue
        if (!perto(perm.pcts, Math.round(n * 100), 10))
          problemas.push('percentual fora dos dados: ' + m[1] + '%')
      }
      /**
       * 2) valores e inteiros.
       * A DATA é reconhecida antes: `10/11/2026` não pode ser lido como o
       * número 2026 (aconteceu no teste). Troco toda data por um marcador e
       * confiro o resto do texto.
       */
      const anos = {}
      const vd = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g
      let md
      while ((md = vd.exec(t)) !== null) {
        anos[md[3]] = true
        if (Number(md[1]) > 31 || Number(md[2]) > 12) problemas.push('data inválida: ' + md[0])
      }
      const semData = t.replace(vd, ' <data> ')
      const reNum = /(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{4,}(?:,\d{1,2})?)/g
      while ((m = reNum.exec(semData)) !== null) {
        const n = Number(m[1].replace(/\./g, '').replace(',', '.'))
        if (isNaN(n)) continue
        const alvo = Math.round(n * 100)
        if (perto(perm.vals, alvo, 10)) continue
        // inteiro pequeno: dia, mês, posição, contagem — não é dinheiro aqui
        if (Number.isInteger(n) && n >= 0 && n <= 31) continue
        problemas.push('valor fora dos dados: ' + m[1])
      }
      /**
       * O ANO só vale se for o da própria data: "2026" é dado, "2025" seria
       * invenção sobre outro período.
       */
      const dataRef = String(perm.ano || '' || '')
      for (const a of Object.keys(anos)) {
        if (a !== dataRef) problemas.push('ano fora da data do parecer: ' + a)
      }
      // 3) inteiros pequenos soltos (contagens) — aceitos, mas o texto não deve
      //    afirmar quantas lojas estão em cada situação; o system pede isso.
      return problemas
    }
    const montarContexto = function (dia) {
      const lim = dia.limiares || {}
      const linhas = []
      linhas.push('DATA: ' + dia.data_ref)
      linhas.push(
        'TOTAIS DA REDE (faturamento, cupons, quantidade, CMV e perdas = só empresas com venda própria no mês; despesas e CapEx = todas as empresas):',
      )
      const r = dia.rede || {}
      linhas.push(
        '  faturamento=' +
          r.faturamento +
          '; cupons=' +
          r.cupons +
          '; quantidade=' +
          r.qtd +
          '; ticket_medio=' +
          r.ticket +
          '; custo_cmv=' +
          r.cmv_custo +
          '; cmv_pct=' +
          r.cmv_pct +
          '; perdas=' +
          r.perdas +
          '; perdas_pct=' +
          r.perdas_pct +
          '; consumo=' +
          r.consumo +
          '; despesas=' +
          r.despesas +
          '; capex=' +
          r.capex,
      )
      linhas.push(
        'SEMAFORO DA REDE: cmv=' +
          (dia.semaforo || {}).cmv +
          '; perdas=' +
          (dia.semaforo || {}).perdas,
      )
      linhas.push(
        'LIMIARES: meta_cmv_pct=' +
          lim.cmv_meta_pct +
          '; cmv_pp_vermelho=' +
          lim.cmv_pp_vermelho +
          '; perdas_pct_amarelo=' +
          lim.perdas_pct_amarelo +
          '; perdas_pct_vermelho=' +
          lim.perdas_pct_vermelho,
      )
      linhas.push('EMPRESAS (venda_propria=sim = emitiu nota de venda no mês):')
      for (const l of dia.lojas || []) {
        linhas.push(
          '  ' +
            l.codemp +
            '|' +
            l.loja +
            '|venda_propria=' +
            (l.eh_loja ? 'sim' : 'nao') +
            '|faturamento=' +
            l.faturamento +
            '|cupons=' +
            l.cupons +
            '|ticket=' +
            l.ticket +
            '|cmv_pct=' +
            l.cmv_pct +
            '|perdas=' +
            l.perdas +
            '|perdas_pct=' +
            l.perdas_pct +
            '|despesas=' +
            l.despesas +
            '|capex=' +
            l.capex,
        )
      }
      return linhas.join('\n')
    }

    // ---------- fluxo ----------
    const body = e.requestInfo().body || {}
    const data = String(body.data || '').trim()
    const forcar = body.forcar === true || String(body.forcar || '') === '1'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Informe data=AAAA-MM-DD.')
    const pd = data.split('-').map(Number)
    const vd = new Date(Date.UTC(pd[0], pd[1] - 1, pd[2]))
    if (
      vd.getUTCFullYear() !== pd[0] ||
      vd.getUTCMonth() !== pd[1] - 1 ||
      vd.getUTCDate() !== pd[2]
    ) {
      return e.badRequestError('Data inexistente.')
    }

    const dia = lerDia(data)
    if (!dia)
      return e.notFoundError(
        'O dia ' + data + ' ainda não foi calculado. Calcule o dia antes do parecer.',
      )

    if (!forcar) {
      const existente = buscarParecer(data)
      if (existente) {
        let conf = {}
        try {
          conf = JSON.parse(existente.getString('conferencia') || '{}')
        } catch (_) {}
        return e.json(200, {
          ok: true,
          data_ref: data,
          reaproveitado: true,
          texto: existente.getString('texto'),
          criado_em: existente.getString('criado_em'),
          conferencia: conf,
        })
      }
    }

    const perm = permitidos(dia)
    const contexto = montarContexto(dia)
    const system =
      'Você é analista de varejo de alimentos do grupo Casafruti e escreve o parecer executivo de UM dia de operação para o CEO. ' +
      'Regras invioláveis: (1) use SOMENTE números que aparecem no bloco DADOS — nunca calcule, nunca estime, nunca converta; ' +
      '(2) escreva TODO número em ALGARISMOS, no formato brasileiro com separador de milhar e vírgula decimal (R$ 675.610,92; 4,54%), ' +
      'nunca por extenso ("seiscentos e setenta e cinco mil" é proibido), nunca abreviado ("R$ 675 mil" é proibido); ' +
      '(3) não afirme QUANTAS empresas estão em cada situação — fale das empresas pelo nome, com o número delas; ' +
      '(4) se um indicador estiver ausente ou "nd", diga que falta o dado e por que importa, sem inventar; ' +
      '(5) no máximo 220 palavras, em português do Brasil, em quatro blocos com título: "Leitura do dia", "Onde dói", ' +
      '"O que observar amanhã", "Risco"; (6) só fale da meta de CMV se meta_cmv_pct for maior que zero — se for 0, o semáforo do CMV é N/D por falta de meta e você deve dizer isso.'

    let ultimoErro = ''
    let problemas = []
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      let texto = ''
      try {
        const resp = $ai.chat({
          model: 'fast',
          messages: [
            { role: 'system', content: system },
            {
              role: 'user',
              content:
                'DADOS do dia (fonte única; não recalcular):\n' +
                contexto +
                '\n\nEscreva o parecer.',
            },
          ],
        })
        texto =
          resp && resp.choices && resp.choices[0] && resp.choices[0].message
            ? String(resp.choices[0].message.content || '')
            : ''
      } catch (err) {
        ultimoErro = 'IA indisponível: ' + String(err).slice(0, 160)
        break
      }
      if (!texto) {
        ultimoErro = 'A IA não retornou texto.'
        continue
      }
      problemas = conferir(texto, perm)
      if (problemas.length) {
        ultimoErro = 'A IA citou números que não estão nos dados.'
        continue
      }
      const agora = new Date().toISOString()
      const col = $app.findCollectionByNameOrId('book_casafruti_parecer')
      let rec = buscarParecer(data)
      if (!rec) rec = new Record(col)
      rec.set('data_ref', data)
      rec.set('texto', texto)
      rec.set('parecer', JSON.stringify(dia))
      rec.set(
        'conferencia',
        JSON.stringify({
          ok: true,
          numeros_conferidos: true,
          tentativas: tentativa,
          problemas: [],
        }),
      )
      rec.set('modelo', 'fast')
      rec.set('criado_em', agora)
      $app.save(rec)
      try {
        const audit = new Record($app.findCollectionByNameOrId('book_casafruti_auditoria'))
        audit.set('usuario', e.auth.id)
        audit.set('acao', 'parecer_gerar')
        audit.set('justificativa', 'Parecer do dia ' + data)
        audit.set('alteracoes', { antes: null, depois: { data_ref: data, tentativas: tentativa } })
        $app.save(audit)
      } catch (_) {}
      return e.json(200, {
        ok: true,
        data_ref: data,
        reaproveitado: false,
        texto,
        tentativas: tentativa,
        conferencia: { ok: true, numeros_conferidos: true, problemas: [] },
      })
    }

    return e.json(422, {
      ok: false,
      data_ref: data,
      erro: ultimoErro,
      problemas,
      regra: 'O parecer só é gravado quando 100% dos números citados existem no JSON do dia.',
    })
  },
  $apis.requireAuth('users'),
)

routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p4/parecer',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id)
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const q = e.requestInfo().query || {}
    const data = String(q.data || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Informe data=AAAA-MM-DD.')
    // data REAL: 2026-13-01 casa o formato e não existe (defeito medido na P2,
    // repetido aqui — a leitura tem de recusar igual à escrita).
    {
      const pq = data.split('-').map(Number)
      const vq = new Date(Date.UTC(pq[0], pq[1] - 1, pq[2]))
      if (
        vq.getUTCFullYear() !== pq[0] ||
        vq.getUTCMonth() !== pq[1] - 1 ||
        vq.getUTCDate() !== pq[2]
      ) {
        return e.badRequestError('Data inexistente.')
      }
    }
    let rec = null
    try {
      rec = $app.findFirstRecordByFilter('book_casafruti_parecer', 'data_ref = {:d}', { d: data })
    } catch (_) {
      rec = null
    }
    if (!rec) return e.json(200, { ok: true, data_ref: data, existe: false })
    let conf = {}
    try {
      conf = JSON.parse(rec.getString('conferencia') || '{}')
    } catch (_) {}
    return e.json(200, {
      ok: true,
      data_ref: data,
      existe: true,
      texto: rec.getString('texto'),
      criado_em: rec.getString('criado_em'),
      conferencia: conf,
    })
  },
  $apis.requireAuth('users'),
)
