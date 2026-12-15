/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — a derivada dá o MESMO número da varredura? (15/12/2026)
 * ==============================================================
 * Antes de trocar a varredura de 48.076 produtos pela leitura das 131 linhas
 * de `casafruti_grupo_metricas`, tenho de provar que as duas dão o mesmo
 * resultado. Trocar por impulso é como o resíduo de R$ 658 nasceu.
 *
 * Comparo, por grupo pai:
 *   · varredura de `produto_metricas` (o que a rota faz hoje)
 *   · derivada de `grupo_metricas` (o que ela passaria a fazer)
 *
 * O critério que precisa bater: descartar loja sem faturamento no mês.
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'

    /* ---------- A) varredura de produto (como a rota faz) ---------- */
    const accP = {}
    let pg = 0
    while (pg < 80) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ch = String(x.getInt('codgrupai'))
        const ce = String(x.getInt('codemp'))
        if (!accP[ch]) accP[ch] = {}
        if (!accP[ch][ce]) {
          accP[ch][ce] = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
        }
        const s = accP[ch][ce]
        s.f[0] += Number(x.getFloat('fat')) || 0
        s.f[1] += Number(x.getFloat('fat_aa')) || 0
        s.f[2] += Number(x.getFloat('fat_ma')) || 0
        s.qd[0] += Number(x.getFloat('qtd')) || 0
        s.qd[1] += Number(x.getFloat('qtd_aa')) || 0
        s.qd[2] += Number(x.getFloat('qtd_ma')) || 0
        s.cu[0] += Number(x.getInt('cup')) || 0
        s.cu[1] += Number(x.getInt('cup_aa')) || 0
        s.cu[2] += Number(x.getInt('cup_ma')) || 0
        s.k += Number(x.getFloat('custo')) || 0
      }
      if (lote.length < 1000) break
      pg++
    }
    const baseP = {}
    for (const ch in accP) {
      const g = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
      for (const ce in accP[ch]) {
        const s = accP[ch][ce]
        if (!(s.f[0] > 0)) continue
        for (let i = 0; i < 3; i++) {
          g.f[i] += s.f[i]
          g.qd[i] += s.qd[i]
          g.cu[i] += s.cu[i]
        }
        g.k += s.k
      }
      if (g.f[0] > 0) baseP[ch] = g
    }

    /* ---------- B) derivada ---------- */
    const accD = {}
    let pgD = 0
    while (pgD < 8) {
      let loteD = []
      try {
        loteD = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const rD of loteD || []) {
        const ch = String(rD.getInt('codgrupai'))
        const ce = String(rD.getInt('codemp'))
        if (!accD[ch]) accD[ch] = {}
        if (!accD[ch][ce]) {
          accD[ch][ce] = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
        }
        const s = accD[ch][ce]
        s.f[0] += Number(rD.getFloat('fat_mes')) || 0
        s.f[1] += Number(rD.getFloat('fat_aa')) || 0
        s.f[2] += Number(rD.getFloat('fat_ma')) || 0
        s.qd[0] += Number(rD.getFloat('qtd_mes')) || 0
        s.qd[1] += Number(rD.getFloat('qtd_aa')) || 0
        s.qd[2] += Number(rD.getFloat('qtd_ma')) || 0
        s.cu[0] += Number(rD.getInt('cup_mes')) || 0
        s.cu[1] += Number(rD.getInt('cup_aa')) || 0
        s.cu[2] += Number(rD.getInt('cup_ma')) || 0
      }
      break
    }
    let pgC = 0
    while (pgC < 8) {
      let loteC = []
      try {
        loteC = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const rC of loteC || []) {
        const ch = String(rC.getInt('codgrupai'))
        const ce = String(rC.getInt('codemp'))
        if (!accD[ch] || !accD[ch][ce]) continue
        accD[ch][ce].k += Number(rC.getFloat('custo_mes')) || 0
      }
      break
    }
    const baseD = {}
    for (const ch in accD) {
      const g = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
      for (const ce in accD[ch]) {
        const s = accD[ch][ce]
        if (!(s.f[0] > 0)) continue
        for (let i = 0; i < 3; i++) {
          g.f[i] += s.f[i]
          g.qd[i] += s.qd[i]
          g.cu[i] += s.cu[i]
        }
        g.k += s.k
      }
      if (g.f[0] > 0) baseD[ch] = g
    }

    /* ---------- C) compara ---------- */
    const chaves = {}
    for (const k in baseP) chaves[k] = 1
    for (const k in baseD) chaves[k] = 1
    const difs = []
    let fatP = 0
    let fatD = 0
    let cusP = 0
    let cusD = 0
    for (const k in chaves) {
      const a = baseP[k] || { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
      const b = baseD[k] || { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0], k: 0 }
      fatP += a.f[0]
      fatD += b.f[0]
      cusP += a.k
      cusD += b.k
      const df = Math.round((a.f[0] - b.f[0]) * 100) / 100
      const dc = Math.round((a.k - b.k) * 100) / 100
      const dq = Math.round((a.qd[0] - b.qd[0]) * 100) / 100
      if (Math.abs(df) > 0.01 || Math.abs(dc) > 0.01 || Math.abs(dq) > 1) {
        if (difs.length < 15) difs.push({ cod: k, dif_fat: df, dif_cus: dc, dif_qtd: dq })
      }
    }

    throw new Error(
      'COMPARA::' +
        JSON.stringify({
          grupos_varredura: Object.keys(baseP).length,
          grupos_derivada: Object.keys(baseD).length,
          fat_varredura: Math.round(fatP * 100) / 100,
          fat_derivada: Math.round(fatD * 100) / 100,
          cus_varredura: Math.round(cusP * 100) / 100,
          cus_derivada: Math.round(cusD * 100) / 100,
          dif_fat: Math.round((fatP - fatD) * 100) / 100,
          dif_cus: Math.round((cusP - cusD) * 100) / 100,
          divergentes: difs,
        }),
    )
  },
  function (app) {},
)
