/// <reference path="../pb_data/types.d.ts" />
// BOOK CASAFRUTI — P2 (leitura)
// GET /backend/v1/casafruti/book-p2?data=AAAA-MM-DD
//   Devolve as linhas do dia (por loja) + os totais da rede + o semáforo,
//   aplicando os limiares de `book_casafruti_config.parametros`.
//
// O semáforo NÃO recalcula nada: compara o KPI já gravado com o limiar.
// Regra do dado ausente: null = "N/D" — nunca vira zero nem verde.
routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p2',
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
    const dias = String(q.dias || '').trim()
    // Formato E existência: 2026-13-01 casa o regex e não é data.
    if (data) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Data inválida.')
      const pd = data.split('-').map(Number)
      const vd = new Date(Date.UTC(pd[0], pd[1] - 1, pd[2]))
      if (
        vd.getUTCFullYear() !== pd[0] ||
        vd.getUTCMonth() !== pd[1] - 1 ||
        vd.getUTCDate() !== pd[2]
      ) {
        return e.badRequestError('Data inexistente.')
      }
    }
    if (!data && !/^\d{4}$/.test(dias))
      return e.badRequestError('Informe data=AAAA-MM-DD ou dias=AAAA.')

    const lerDia = function (dia) {
      const linhas = []
      for (let off = 0; ; off += 200) {
        const lote = $app.findRecordsByFilter(
          'book_casafruti_diario',
          'data_ref = {:d}',
          'codemp',
          200,
          off,
          { d: dia },
        )
        for (const r of lote) linhas.push(r)
        if (lote.length < 200) break
      }
      return linhas
    }

    const cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
    let par = {}
    try {
      par = JSON.parse(cfg.getString('parametros') || '{}')
    } catch (_) {
      par = {}
    }

    /**
     * VALOR DE CAMPO NUMÉRICO SEM CONFUNDIR AUSENTE COM ZERO.
     * `getFloat` devolve 0 para campo nulo — o que transformaria "N/D" em
     * "0,00" e pintaria verde. `getRaw` preserva o nulo.
     */
    const nv = function (rec, campo) {
      const bruto = rec.getRaw(campo)
      if (bruto === null || bruto === undefined || bruto === '') return null
      const x = Number(bruto)
      return isNaN(x) ? null : x
    }
    const r2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    /**
     * SEMÁFORO — regras objetivas, todas comparando dois números já gravados:
     *   CMV %     acima da META em p.p. (meta vem de `cmv_meta_pct`)
     *   PERDAS %  perdas ÷ faturamento × 100, por limiar amarelo/vermelho
     * N/D quando falta o numerador, o denominador OU a meta: nunca verde por
     * falta de dado. Meta de CMV não existe no ERP hoje (TGFMET vazio, medido
     * 26/12) — sem ela o semáforo do CMV é N/D, não "vermelho por 0".
     */
    const metaCmv = Number(par.cmv_meta_pct) > 0 ? Number(par.cmv_meta_pct) : null
    const sinalCmv = function (pct) {
      if (pct === null || metaCmv === null) return 'nd'
      const pp = Number(par.cmv_pp_vermelho) || 0
      if (pct - metaCmv >= pp) return 'vermelho'
      if (pct - metaCmv > 0) return 'amarelo'
      return 'verde'
    }
    const cor = function (valor, amarelo, vermelho, regra) {
      if (valor === null) return 'nd'
      if (regra === 'maior_pior') {
        if (valor >= vermelho) return 'vermelho'
        if (amarelo !== null && valor >= amarelo) return 'amarelo'
        return 'verde'
      }
      if (valor >= vermelho) return 'vermelho'
      if (amarelo !== null && valor >= amarelo) return 'amarelo'
      return 'verde'
    }

    if (data) {
      const linhas = lerDia(data)
      const lojas = []
      const tot = {
        faturamento: 0,
        cupons: 0,
        qtd: 0,
        cmv_custo: 0,
        perdas: 0,
        consumo: 0,
        despesas: 0,
        capex: 0,
      }
      let temCusto = false
      for (const r of linhas) {
        const fat = r.getFloat('faturamento') || 0
        const custo = nv(r, 'cmv_custo')
        const perdas = r.getFloat('perdas') || 0
        /**
         * CD FORA DOS TOTAIS DE LOJA — o mesmo critério da tela: o CD fatura
         * mas não vende, então o custo dele é zero e, somado ao denominador,
         * derrubava o CMV da rede (medido 10/11/2026: 34,59% em vez de ~47,8%).
         * Ele continua na lista, identificado, e com os próprios números.
         */
        const ehLoja = r.getBool('eh_loja')
        if (ehLoja) {
          tot.faturamento += fat
          tot.cupons += r.getInt('cupons') || 0
          tot.qtd += r.getFloat('qtd') || 0
          if (custo !== null) {
            tot.cmv_custo += custo
            temCusto = true
          }
        }
        /**
         * PERDAS E CONSUMO SOMAM TODAS AS EMPRESAS — régua da tela de Perdas.
         * MEDIDO em nov/2026: restringir a perdas/consumo às lojas do
         * faturamento deixava R$ 939,25 de fora (CD RJ e CONDE), e o card da
         * tela soma 567.537,56 — o total com todas as empresas. Faturamento,
         * cupons, quantidade e CMV continuam só de loja, porque é assim que a
         * tela de Desempenho os calcula.
         */
        tot.perdas += perdas
        tot.consumo += r.getFloat('consumo') || 0
        tot.despesas += r.getFloat('despesas') || 0
        tot.capex += r.getFloat('capex') || 0
        const cmvPct = fat > 0 && custo !== null ? (custo / fat) * 100 : null
        const perdasPct = fat > 0 ? (perdas / fat) * 100 : null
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
            cmv: sinalCmv(cmvPct === null ? null : r2(cmvPct)),
            perdas: cor(
              perdasPct === null ? null : r2(perdasPct),
              Number(par.perdas_pct_amarelo) || 0,
              Number(par.perdas_pct_vermelho) || 0,
              'maior_pior',
            ),
          },
        })
      }
      lojas.sort(function (a, b) {
        return a.codemp - b.codemp
      })
      const cmvRede =
        tot.faturamento > 0 && temCusto ? (tot.cmv_custo / tot.faturamento) * 100 : null
      const perdasRede = tot.faturamento > 0 ? (tot.perdas / tot.faturamento) * 100 : null
      return e.json(200, {
        ok: true,
        data_ref: data,
        calculado: linhas.length > 0,
        lojas,
        rede: {
          faturamento: r2(tot.faturamento),
          cupons: tot.cupons,
          qtd: r2(tot.qtd),
          ticket: tot.cupons > 0 ? r2(tot.faturamento / tot.cupons) : null,
          cmv_custo: temCusto ? r2(tot.cmv_custo) : null,
          cmv_pct: cmvRede === null ? null : r2(cmvRede),
          perdas: r2(tot.perdas),
          perdas_pct: perdasRede === null ? null : r2(perdasRede),
          consumo: r2(tot.consumo),
          despesas: r2(tot.despesas),
          capex: r2(tot.capex),
        },
        semaforo: {
          cmv: sinalCmv(cmvRede === null ? null : r2(cmvRede)),
          perdas: cor(
            perdasRede === null ? null : r2(perdasRede),
            Number(par.perdas_pct_amarelo) || 0,
            Number(par.perdas_pct_vermelho) || 0,
            'maior_pior',
          ),
        },
        limiares: par,
      })
    }

    // dias=AAAA → série do ano (dia × rede), só o que está calculado
    const linhas = []
    for (let off = 0; ; off += 500) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_diario',
        'data_ref ~ {:ano}',
        'data_ref',
        500,
        off,
        { ano: dias + '-' },
      )
      for (const r of lote) linhas.push(r)
      if (lote.length < 500) break
    }
    const porDia = {}
    for (const r of linhas) {
      if (!r.getBool('eh_loja')) continue
      const d = r.getString('data_ref')
      if (!porDia[d])
        porDia[d] = {
          data_ref: d,
          faturamento: 0,
          cupons: 0,
          cmv_custo: 0,
          perdas: 0,
          despesas: 0,
          capex: 0,
          temCusto: false,
        }
      const o = porDia[d]
      o.faturamento += r.getFloat('faturamento') || 0
      o.cupons += r.getInt('cupons') || 0
      if (r.getFloat('cmv_custo')) {
        o.cmv_custo += r.getFloat('cmv_custo')
        o.temCusto = true
      }
      o.perdas += r.getFloat('perdas') || 0
      o.despesas += r.getFloat('despesas') || 0
      o.capex += r.getFloat('capex') || 0
    }
    const serie = Object.keys(porDia)
      .sort()
      .map(function (d) {
        const o = porDia[d]
        return {
          data_ref: d,
          faturamento: r2(o.faturamento),
          cupons: o.cupons,
          // valores brutos junto dos percentuais: a soma do mês tem de poder
          // ser refeita no centavo, não a partir de percentuais arredondados
          cmv_custo: o.temCusto ? r2(o.cmv_custo) : null,
          cmv_pct: o.temCusto && o.faturamento > 0 ? r2((o.cmv_custo / o.faturamento) * 100) : null,
          perdas: r2(o.perdas),
          perdas_pct: o.faturamento > 0 ? r2((o.perdas / o.faturamento) * 100) : null,
          despesas: r2(o.despesas),
          capex: r2(o.capex),
        }
      })
    return e.json(200, { ok: true, ano: dias, dias_calculados: serie.length, serie })
  },
  $apis.requireAuth('users'),
)
