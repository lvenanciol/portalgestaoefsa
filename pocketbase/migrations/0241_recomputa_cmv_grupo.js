/// <reference path="../pb_data/types.d.ts" />
/**
 * RECOMPUTA `casafruti_cmv_grupo` A PARTIR DO PRODUTO — 14/12/2026
 * ===============================================================
 * PROBLEMA (medido em 14/12, sonda 0240):
 *   produto_metricas  → custo R$ 1.154.606,48 (12 grupos pai, 90 filho)
 *   cmv_grupo         → custo R$ 1.128.502,54 (gravado pela carga ?cmv=carga)
 * A rota `grupos-arvore` lê `cmv_grupo`. Ou seja: mesmo com o hook corrigido,
 * ela devolve o número antigo porque o DADO está antigo.
 *
 * Esta migration alinha o dado: recalcula `custo_mes/aa/ma` e `qtd_mes/aa/ma`
 * de cada (periodo, codemp, nivel, codgrupo) somando `produto_metricas` — a
 * origem primária que o dono definiu — e grava em `casafruti_cmv_grupo`.
 *
 * Respeita a regra do card: loja sem faturamento no mês não compõe.
 * Idempotente: pode rodar quantas vezes for preciso.
 *
 * NÃO é sonda: é correção de dado. Mas também pode ser removida depois que o
 * cron (`?prodmetricas=carga`) passar a gravar isso sozinho todo dia.
 */
migrate(
  function (app) {
    const col = app.findCollectionByNameOrId('casafruti_cmv_grupo')
    const resumo = {}

    for (const per of ['202611', '202612']) {
      const acc = {}
      let pg = 0
      let lidos = 0

      while (pg < 60) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'id',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const x of lote) {
          const ce = x.getInt('codemp')
          const fat = Number(x.getFloat('fat')) || 0
          /* loja sem faturamento no mês não compõe, igual ao card */
          if (!(fat > 0)) continue
          const gf = x.getInt('codgrupo')
          const gp = x.getInt('codgrupai')
          const custo = Number(x.getFloat('custo')) || 0
          const custoAA = Number(x.getFloat('custo_aa')) || 0
          const custoMA = Number(x.getFloat('custo_ma')) || 0
          const qtd = Number(x.getFloat('qtd')) || 0
          const qtdAA = Number(x.getFloat('qtd_aa')) || 0
          const qtdMA = Number(x.getFloat('qtd_ma')) || 0

          const alvos = [
            { niv: 'filho', cod: gf, nome: x.getString('codgrupo') === '' ? null : null },
            { niv: 'pai', cod: gp, nome: null },
          ]
          for (const a of alvos) {
            if (a.cod === null || a.cod === undefined) continue
            const k = a.niv + '_' + ce + '_' + a.cod
            if (!acc[k]) {
              acc[k] = {
                niv: a.niv,
                ce: ce,
                cod: a.cod,
                cm: 0,
                caa: 0,
                cma: 0,
                qm: 0,
                qaa: 0,
                qma: 0,
              }
            }
            const z = acc[k]
            z.cm += custo
            z.caa += custoAA
            z.cma += custoMA
            z.qm += qtd
            z.qaa += qtdAA
            z.qma += qtdMA
          }
          lidos++
        }
        if (lote.length < 1000) break
        pg++
      }

      let gravados = 0
      let criados = 0
      for (const k in acc) {
        const z = acc[k]
        try {
          let rec = null
          try {
            rec = app.findFirstRecordByFilter(
              'casafruti_cmv_grupo',
              "periodo = '" +
                per +
                "' && codemp = " +
                z.ce +
                " && nivel = '" +
                z.niv +
                "' && codgrupo = " +
                z.cod,
            )
          } catch (_) {}
          const alvo = rec || new Record(col)
          if (!rec) criados++
          alvo.set('periodo', per)
          alvo.set('codemp', z.ce)
          alvo.set('nivel', z.niv)
          alvo.set('codgrupo', z.cod)
          alvo.set('custo_mes', Math.round(z.cm * 100) / 100)
          alvo.set('custo_aa', Math.round(z.caa * 100) / 100)
          alvo.set('custo_ma', Math.round(z.cma * 100) / 100)
          alvo.set('qtd_mes', Math.round(z.qm * 1000) / 1000)
          alvo.set('qtd_aa', Math.round(z.qaa * 1000) / 1000)
          alvo.set('qtd_ma', Math.round(z.qma * 1000) / 1000)
          alvo.set('fonte', 'produto_metricas (CUSSEMICM)')
          app.save(alvo)
          gravados++
        } catch (eG) {
          try {
            console.log('[rec-cmv] falhou ' + k + ': ' + String(eG).slice(0, 90))
          } catch (_) {}
        }
      }

      resumo[per] = {
        lidos: lidos,
        chaves: Object.keys(acc).length,
        gravados: gravados,
        criados: criados,
      }
      try {
        console.log(
          '[rec-cmv] ' +
            per +
            ' lidos=' +
            lidos +
            ' chaves=' +
            Object.keys(acc).length +
            ' gravados=' +
            gravados,
        )
      } catch (_) {}
    }

    try {
      console.log('[rec-cmv] RESUMO ' + JSON.stringify(resumo))
    } catch (_) {}
  },
  function (app) {},
)
