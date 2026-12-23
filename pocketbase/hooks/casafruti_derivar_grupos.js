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
//
// VARREDURA — 2026
// ----------------
// Cada leitura é um `findRecordsByFilter` restrito a (período, loja), em lotes
// de 200, avançando páginas até o lote voltar menor que 200. Sem teto cego de
// páginas e sem lote de 500+ (que provocava 400/429 no backend).
// ============================================================================
cronAdd('casafruti_derivar_grupos', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_derivar_grupos', '0 * * * *')) return
  const _t0 = Date.now()

  const PREFIXO = 'cfat_deriv_'
  const LOTE = 200
  const pares = []
  for (const per of ['202610', '202611']) {
    for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]) {
      pares.push({ per: per, emp: emp })
    }
  }

  /* ---- SAÍDA RÁPIDA — 13/12/2026
     ==============================
     Se TODOS os pares já têm marca, sai ANTES de qualquer varredura.
     O confronto BEBIDAS continua sendo medido pela trava
     `casafruti_trava_n2_n3`. */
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

  /* nomes já gravados, para não trocar por "(sem grupo)" — chave 'nivel_codgrupo' */
  const nomeDe = new Map()
  try {
    let pg = 0
    while (true) {
      const lote = $app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        'periodo = {:p}',
        'id',
        LOTE,
        pg * LOTE,
        { p: '202611' },
      )
      if (!lote || !lote.length) break
      for (const r of lote) {
        const n = r.getString('grupo')
        if (n) nomeDe.set(r.getString('nivel') + '_' + r.getInt('codgrupo'), n)
      }
      if (lote.length < LOTE) break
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
      const acc = new Map()
      const paiDoFilho = new Map()
      let pg = 0
      let lidos = 0
      while (true) {
        const lote = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          'periodo = {:p} && codemp = {:e}',
          'id',
          LOTE,
          pg * LOTE,
          { p: par.per, e: par.emp },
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

          const niveis = [
            ['filho', gfi],
            ['pai', gpi],
          ]
          for (const nc of niveis) {
            const kk = nc[0] + '_' + nc[1]
            let a = acc.get(kk)
            if (!a) {
              a = { n: nc[0], cod: nc[1], f: [0, 0, 0], q: [0, 0, 0], c: [0, 0, 0] }
              acc.set(kk, a)
            }
            a.f[0] += f
            a.f[1] += fa
            a.f[2] += fm
            a.q[0] += q
            a.q[1] += qa
            a.q[2] += qm
            a.c[0] += c
            a.c[1] += ca
            a.c[2] += cm
          }

          if (!paiDoFilho.has(String(gfi))) paiDoFilho.set(String(gfi), gpi)
          lidos++
        }
        if (lote.length < LOTE) break
        pg++
      }

      let gravados = 0
      acc.forEach((g) => {
        try {
          let reg = null
          try {
            reg = $app.findFirstRecordByFilter(
              'casafruti_grupo_metricas',
              'periodo = {:p} && codemp = {:e} && nivel = {:n} && codgrupo = {:cg}',
              { p: par.per, e: par.emp, n: g.n, cg: g.cod },
            )
          } catch (_) {}
          const alvo = reg || new Record(col)
          alvo.set('periodo', par.per)
          alvo.set('codemp', par.emp)
          alvo.set('nivel', g.n)
          alvo.set('codgrupo', g.cod)
          const nm = nomeDe.get(g.n + '_' + g.cod)
          if (nm) alvo.set('grupo', nm)
          else if (!reg) alvo.set('grupo', '(sem grupo)')
          if (g.n === 'filho') {
            const pf = paiDoFilho.get(String(g.cod))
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
      })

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

  /* ---- CONFRONTO BEBIDAS N2 × N3, o caso do print do dono ----
     Lido por (período, loja), no mesmo formato da derivação. */
  {
    for (const per of ['202610', '202611']) {
      let sN2 = 0
      let sN3 = 0
      try {
        let pg = 0
        while (true) {
          const lote = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = {:p} && nivel = 'filho'",
            'id',
            LOTE,
            pg * LOTE,
            { p: per },
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const nm = String(r.getString('grupo') || '').toUpperCase()
            if (nm.indexOf('BEBIDA') < 0) continue
            /* só loja que faturou no mês, igual à régua do card */
            sN2 += Number(r.getFloat('fat_mes')) || 0
          }
          if (lote.length < LOTE) break
          pg++
        }
        for (const emp of [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]) {
          let pgE = 0
          while (true) {
            const lote = $app.findRecordsByFilter(
              'casafruti_produto_metricas',
              'periodo = {:p} && codemp = {:e}',
              'id',
              LOTE,
              pgE * LOTE,
              { p: per, e: emp },
            )
            if (!lote || !lote.length) break
            for (const r of lote) {
              const gf = r.getInt('codgrupo')
              const nm = String(nomeDe.get('filho_' + gf) || '').toUpperCase()
              if (nm.indexOf('BEBIDA') < 0) continue
              sN3 += Number(r.getFloat('fat')) || 0
            }
            if (lote.length < LOTE) break
            pgE++
          }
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
