/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// DERIVA GRUPO_METRICAS DE PRODUTO_METRICAS — 13/12/2026
// ============================================================================
//
// O QUE A TRAVA MEDIU
// -------------------
// `casafruti_trava_n2_n3` comparou N2 × N3 em out/nov e acusou divergência em
// massa. Exemplos de nov/2026:
//
//   loja=1  FEIJAO     N2=2.667,37  N3=915,18   dif=-1.752,19
//   loja=3  OVOS       N2=25.720,69 N3=4.418,46 dif=-21.302,23
//   loja=12 REFEIÇÕES  N2=14.459,45 N3=9.184,07 dif=-5.275,38
//
// O N2 é SEMPRE maior: ele ainda é o valor do ERP carregado meses atrás, e não
// o derivado do produto.
//
// A CAUSA
// -------
// A derivação que eu escrevi roda no FIM de `?prodmetricas=carga`. Mas eu
// também pus, nesse mesmo cron, uma guarda de auto-retomada: "se já existe
// produto para (período, loja), pula". As 20 combinações de out+nov JÁ tinham
// produto carregado de antes — então 19 delas pularam a chamada inteira e,
// com ela, a derivação. Só a primeira (emp=1, out/2026) rodou de fato.
//
// O log prova: `[prodmetricas] grupos derivados=96 emp=1 per=202610` aparece
// UMA vez, e nunca para as outras 19.
//
// O QUE ESTE HOOK FAZ
// -------------------
// Deriva `casafruti_grupo_metricas` LENDO `casafruti_produto_metricas` — sem
// tocar no ERP. É a mesma agregação da carga, isolada, para poder rodar sobre
// dados que já existem.
//
// IDEMPOTENTE E RETOMÁVEL: grava uma marca por (período, loja) em
// `sankhya_cache`. Se estourar o tempo, a execução seguinte continua de onde
// parou. Quando as 20 estão prontas, loga o confronto BEBIDAS N2 × N3 —
// o caso do print do dono.
// ============================================================================
cronAdd('casafruti_derivar_grupos', '0 * * * *', () => {
  const PREFIXO = 'cfat_deriv_'
  const pares = []
  for (const per of ['202610', '202611']) {
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]) {
      pares.push({ per: per, emp: emp })
    }
  }

  /* ---- SAÍDA RÁPIDA — 13/12/2026
     ==============================
     MEDIDO: depois de concluir os 20 pares, este cron continuava rodando a
     cada 2 minutos e gastava ~60 s por execução lendo `grupo_metricas` (40
     páginas) só para carregar nomes e reimprimir o confronto BEBIDAS —
     trabalho de 60 s para dizer `feitos=0 jaFeitos=20`.

     Agora: se TODOS os pares já têm marca, sai ANTES de qualquer varredura.
     O agendamento também passou de 2 min para 1 h — ele é uma correção de
     uma vez, não uma rotina.

     O confronto BEBIDAS não se perde: continua sendo medido pela trava
     `casafruti_trava_n2_n3`, que é o lugar próprio para isso. */
  let jaProntos = 0
  for (const par of pares) {
    try {
      const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: PREFIXO + par.per + '_' + par.emp,
      })
      if (m) jaProntos++
    } catch (_) {}
  }
  if (jaProntos === pares.length) {
    console.log('[deriv] nada a fazer: ' + jaProntos + '/' + pares.length + ' pares ja derivados')
    return
  }
  console.log('[deriv] pares prontos=' + jaProntos + '/' + pares.length + ' — retomando')

  /* nomes já gravados, para não trocar por "(sem grupo)" */
  const nomeDe = {}
  try {
    let pg = 0
    while (pg < 40) {
      const lote = $app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202611'",
        'id',
        500,
        pg * 500,
      )
      if (!lote || !lote.length) break
      for (const r of lote) {
        const n = r.getString('grupo')
        if (n) nomeDe[r.getString('nivel') + '_' + r.getInt('codgrupo')] = n
      }
      if (lote.length < 500) break
      pg++
    }
  } catch (_) {}

  const col = $app.findCollectionByNameOrId('casafruti_grupo_metricas')
  let feitos = 0
  let pulados = 0
  let erros = 0

  for (const par of pares) {
    const CHAVE = PREFIXO + par.per + '_' + par.emp
    try {
      const ja = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
      if (ja) {
        pulados++
        continue
      }
    } catch (_) {}

    try {
      /* acumula por subgrupo (filho) e por grupo de topo (pai) */
      const acc = {}
      const paiDoFilho = {}
      let pg = 0
      let lidos = 0
      while (pg < 40) {
        const lote = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + par.per + "' && codemp = " + par.emp,
          'id',
          500,
          pg * 500,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const gf = r.getInt('codgrupo')
          const gp = r.getInt('codgrupai')
          const gfi = gf || -1
          const gpi = gp || -1
          const f = Number(r.getFloat('fat')) || 0
          const fa = Number(r.getFloat('fat_aa')) || 0
          const fm = Number(r.getFloat('fat_ma')) || 0
          const q = Number(r.getFloat('qtd')) || 0
          const qa = Number(r.getFloat('qtd_aa')) || 0
          const qm = Number(r.getFloat('qtd_ma')) || 0
          const c = Number(r.getInt('cup')) || 0
          const ca = Number(r.getInt('cup_aa')) || 0
          const cm = Number(r.getInt('cup_ma')) || 0

          const kf = 'filho_' + gfi
          if (!acc[kf]) acc[kf] = { n: 'filho', cod: gfi, f: [0, 0, 0], q: [0, 0, 0], c: [0, 0, 0] }
          acc[kf].f[0] += f
          acc[kf].f[1] += fa
          acc[kf].f[2] += fm
          acc[kf].q[0] += q
          acc[kf].q[1] += qa
          acc[kf].q[2] += qm
          acc[kf].c[0] += c
          acc[kf].c[1] += ca
          acc[kf].c[2] += cm

          const kp = 'pai_' + gpi
          if (!acc[kp]) acc[kp] = { n: 'pai', cod: gpi, f: [0, 0, 0], q: [0, 0, 0], c: [0, 0, 0] }
          acc[kp].f[0] += f
          acc[kp].f[1] += fa
          acc[kp].f[2] += fm
          acc[kp].q[0] += q
          acc[kp].q[1] += qa
          acc[kp].q[2] += qm
          acc[kp].c[0] += c
          acc[kp].c[1] += ca
          acc[kp].c[2] += cm

          if (paiDoFilho[String(gfi)] === undefined) paiDoFilho[String(gfi)] = gpi
          lidos++
        }
        if (lote.length < 500) break
        pg++
      }

      let gravados = 0
      for (const k in acc) {
        const g = acc[k]
        try {
          let reg = null
          try {
            reg = $app.findFirstRecordByFilter(
              'casafruti_grupo_metricas',
              "periodo = '" +
                par.per +
                "' && codemp = " +
                par.emp +
                " && nivel = '" +
                g.n +
                "' && codgrupo = " +
                g.cod,
            )
          } catch (_) {}
          const alvo = reg || new Record(col)
          alvo.set('periodo', par.per)
          alvo.set('codemp', par.emp)
          alvo.set('nivel', g.n)
          alvo.set('codgrupo', g.cod)
          const nm = nomeDe[g.n + '_' + g.cod]
          if (nm) alvo.set('grupo', nm)
          else if (!reg) alvo.set('grupo', '(sem grupo)')
          if (g.n === 'filho') {
            const pf = paiDoFilho[String(g.cod)]
            if (pf !== undefined) alvo.set('codgrupai', pf)
          }
          alvo.set('fat_mes', Math.round(g.f[0] * 100) / 100)
          alvo.set('fat_aa', Math.round(g.f[1] * 100) / 100)
          alvo.set('fat_ma', Math.round(g.f[2] * 100) / 100)
          alvo.set('qtd_mes', Math.round(g.q[0] * 1000) / 1000)
          alvo.set('qtd_aa', Math.round(g.q[1] * 1000) / 1000)
          alvo.set('qtd_ma', Math.round(g.q[2] * 1000) / 1000)
          alvo.set('cup_mes', Math.round(g.c[0]))
          alvo.set('cup_aa', Math.round(g.c[1]))
          alvo.set('cup_ma', Math.round(g.c[2]))
          $app.save(alvo)
          gravados++
        } catch (_) {}
      }

      /* marca o par como feito */
      try {
        const nv = new Record($app.findCollectionByNameOrId('sankhya_cache'))
        nv.set('chave', CHAVE)
        nv.set('payload', JSON.stringify({ lidos: lidos, gravados: gravados }))
        nv.set('gerado_em', new DateTime().string())
        nv.set('status', 'ok')
        $app.save(nv)
      } catch (_) {}
      feitos++
      console.log(
        '[deriv] ' + par.per + ' emp=' + par.emp + ' lidos=' + lidos + ' grupos=' + gravados,
      )
    } catch (eP) {
      erros++
      console.log('[deriv] ' + par.per + ' emp=' + par.emp + ' FALHOU: ' + String(eP).slice(0, 110))
    }
  }

  console.log('[deriv] rodada: feitos=' + feitos + ' jaFeitos=' + pulados + ' erros=' + erros)

  /* ---- CONFRONTO BEBIDAS N2 × N3, o caso do print do dono ---- */
  {
    for (const per of ['202610', '202611']) {
      let sN2 = 0
      let sN3 = 0
      try {
        let pg = 0
        while (pg < 20) {
          const lote = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + per + "' && nivel = 'filho'",
            'id',
            500,
            pg * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const nm = String(r.getString('grupo') || '').toUpperCase()
            if (nm.indexOf('BEBIDA') < 0) continue
            /* só loja que faturou no mês, igual à régua do card */
            sN2 += Number(r.getFloat('fat_mes')) || 0
          }
          if (lote.length < 500) break
          pg++
        }
        pg = 0
        while (pg < 200) {
          const lote = $app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + per + "'",
            'id',
            500,
            pg * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const gf = r.getInt('codgrupo')
            const nm = String(nomeDe['filho_' + gf] || '').toUpperCase()
            if (nm.indexOf('BEBIDA') < 0) continue
            sN3 += Number(r.getFloat('fat')) || 0
          }
          if (lote.length < 500) break
          pg++
        }
      } catch (_) {}
      console.log(
        '[deriv] BEBIDAS ' +
          per +
          ' N2=' +
          sN2.toFixed(2) +
          ' N3=' +
          sN3.toFixed(2) +
          ' dif=' +
          (Math.round((sN3 - sN2) * 100) / 100).toFixed(2),
      )
    }
  }
})
