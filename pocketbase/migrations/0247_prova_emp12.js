/// <reference path="../pb_data/types.d.ts" />
/**
 * RECARGA DA LOJA 12 EM DEZ/2026 — PROVA DA CORREÇÃO (14/12/2026)
 * ===============================================================
 * RÉGUA DE ANTES (medida, sonda 0247):
 *   emp12 dez/2026 — 6.155 produtos · só 19 com custo · fato R$ 863.229,30 ·
 *   custo R$ 6.396,69 · **0,74%** de CMV
 *
 * A correção de v0.0.2148 fez a consulta ao ERP parar de sobrescrever com zero
 * o custo que a tabela local já tinha. Esta migration dispara a recarga da
 * loja 12 e, na sequência, mede o resultado — a mesma régua.
 *
 * Idempotente: a recarga apaga o período/loja antes de gravar.
 * Se falhar, não deixa lixo: não grava nada além do que a rota já grava.
 */
migrate(
  function (app) {
    let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (!pbUrl || pbUrl.indexOf('http') !== 0) {
      pbUrl = ''
      try {
        const st = app.settings()
        const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
        if (host && host.indexOf('http') === 0) {
          const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
          pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
        }
      } catch (_) {}
    }
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const out = { rota: null }
    try {
      const r = $http.send({
        url:
          pbUrl +
          '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=12&ano=2026&mes=12',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 240,
      })
      out.rota = { status: r.statusCode, resposta: r.json || null }
    } catch (e) {
      out.rota = { erro: String(e).slice(0, 120) }
    }

    /* MEDE DEPOIS — mesma régua da sonda 0247 */
    let pg = 0
    let produtos = 0
    let comCusto = 0
    let fat = 0
    let custo = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '202612' && codemp = 12",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        produtos++
        const c = Number(x.getFloat('custo')) || 0
        if (c > 0.01) comCusto++
        fat += Number(x.getFloat('fat')) || 0
        custo += c
      }
      if (lote.length < 1000) break
      pg++
    }
    out.depois = {
      produtos: produtos,
      com_custo: comCusto,
      sem_custo: produtos - comCusto,
      fat: Math.round(fat * 100) / 100,
      custo: Math.round(custo * 100) / 100,
      pct: fat ? Math.round((custo / fat) * 10000) / 100 : null,
    }
    out.antes = { com_custo: 19, produtos: 6155, custo: 6396.69, fat: 863229.3, pct: 0.74 }

    throw new Error('PROVA_EMP12::' + JSON.stringify(out))
  },
  function (app) {},
)
