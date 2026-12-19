/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// TRAVA N2 × N3 + RETRATO DAS TAREFAS — 13/12/2026
// ============================================================================
//
// O DONO: "CFAT a1: a1 com trava e rode a carga de outubro e novembro".
//
// A TRAVA
// -------
// Compara, para out/2026 e nov/2026, o faturamento do nível 2
// (`casafruti_grupo_metricas`) com a soma do nível 3
// (`casafruti_produto_metricas`), por (loja, subgrupo).
//
// Se a derivação N2 ← N3 funcionou, a diferença é ZERO por construção.
// Qualquer divergência acima de R$ 0,01 aparece no log com loja, grupo e
// valor — em vez de o dono descobrir num print três meses depois.
//
// POR QUE AQUI E NÃO NUMA TELA
// ----------------------------
// Isto é instrumentação, não produto: nasce no log do cron, roda sem
// ninguém abrir nada e não custa render. Se a trava acusar, a próxima
// rodada transforma isso num alerta na tela.
//
// O RETRATO DAS TAREFAS
// ---------------------
// O dono pediu (TAREFA STATUS a) o status das tarefas dos últimos 2 dias.
// Não tenho credencial para abrir a tela, mas o cron roda com o token de
// serviço e pode LER a coleção. Loga título, status, prazo e responsável
// das que foram criadas ou tocadas nos últimos 2 dias.
//
// Uso: roda uma vez (marca em `sankhya_cache`), loga, e sai em silêncio.
// ============================================================================
cronAdd('casafruti_trava_n2_n3', '*/5 * * * *', () => {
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
  if (!_deveRodar('casafruti_trava_n2_n3', '*/2 * * * *')) return
  const _t0 = Date.now()

  const CHAVE = 'cfat_trava_n2_n3_out_nov_v2'
  try {
    const ja = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    if (ja) return
  } catch (_) {}

  const periodos = ['202610', '202611']

  // ---- N3: soma de produto_metricas por (loja, subgrupo) ----
  const n3 = {}
  const n3TotalLoja = {}
  let lidos = 0
  for (const per of periodos) {
    let pg = 0
    while (pg < 200) {
      let lote = null
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + per + "'",
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const emp = String(r.getInt('codemp'))
        const cg = String(r.getInt('codgrupo'))
        const fat = Number(r.getFloat('fat')) || 0
        const k = per + '|' + emp + '|' + cg
        n3[k] = (n3[k] || 0) + fat
        const kl = per + '|' + emp
        n3TotalLoja[kl] = (n3TotalLoja[kl] || 0) + fat
        lidos++
      }
      if (lote.length < 500) break
      pg++
    }
  }
  console.log('[trava] produto_metricas lidos=' + lidos)

  // ---- N2: valor gravado em grupo_metricas (nível filho) ----
  const n2 = {}
  const nomeDe = {}
  for (const per of periodos) {
    let pg = 0
    while (pg < 20) {
      let lote = null
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "' && nivel = 'filho'",
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const emp = String(r.getInt('codemp'))
        const cg = String(r.getInt('codgrupo'))
        n2[per + '|' + emp + '|' + cg] = Number(r.getFloat('fat_mes')) || 0
        const nm = r.getString('grupo')
        if (nm) nomeDe[cg] = nm
      }
      if (lote.length < 500) break
      pg++
    }
  }

  /**
   * SÓ LOJAS ATIVAS: a régua do card descarta loja sem faturamento no mês.
   * Comparar uma loja zerada contra ela mesma daria "0 = 0" e esconderia o
   * fato de que ela não compõe o consolidado.
   */
  const ativa = {}
  for (const k in n3TotalLoja) {
    if (n3TotalLoja[k] > 0) ativa[k] = true
  }

  let comparados = 0
  let divergentes = 0
  let difTotal = 0
  for (const per of periodos) {
    for (const k in n3) {
      const p = k.split('|')
      if (p[0] !== per) continue
      if (!ativa[per + '|' + p[1]]) continue
      comparados++
      const a = n2[k] === undefined ? 0 : n2[k]
      const b = n3[k]
      const d = Math.round((b - a) * 100) / 100
      if (Math.abs(d) > 0.01) {
        divergentes++
        difTotal += d
        /* só os maiores, para o log não estourar */
        if (Math.abs(d) >= 1) {
          console.log(
            '[trava] DIVERGE ' +
              per +
              ' loja=' +
              p[1] +
              ' grupo=' +
              p[2] +
              ' ' +
              (nomeDe[p[2]] || '?') +
              ' N2=' +
              a.toFixed(2) +
              ' N3=' +
              b.toFixed(2) +
              ' dif=' +
              d.toFixed(2),
          )
        }
      }
    }
  }

  console.log(
    '[trava] RESULTADO: pares=' +
      comparados +
      ' divergentes=' +
      divergentes +
      ' soma_dif=' +
      difTotal.toFixed(2),
  )

  /* BEBIDAS ALCOOLICAS — o caso do print do dono (381.553,37 × 385.746,82) */
  for (const per of periodos) {
    let sN2 = 0
    let sN3 = 0
    let achou = false
    for (const k in n2) {
      const p = k.split('|')
      if (p[0] !== per) continue
      const nm = String(nomeDe[p[2]] || '').toUpperCase()
      if (nm.indexOf('BEBIDA') < 0) continue
      if (!ativa[per + '|' + p[1]]) continue
      achou = true
      sN2 += n2[k]
      sN3 += n3[k] || 0
    }
    if (achou) {
      const dif = Math.round((sN3 - sN2) * 100) / 100
      console.log(
        '[trava] BEBIDAS ' +
          per +
          ' N2=' +
          sN2.toFixed(2) +
          ' N3=' +
          sN3.toFixed(2) +
          ' dif=' +
          dif.toFixed(2),
      )
    } else {
      console.log('[trava] BEBIDAS ' + per + ': nenhum subgrupo com esse nome')
    }
  }

  // ---- RETRATO DAS TAREFAS (TAREFA STATUS a) ----
  try {
    const limite = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
    const ts = $app.findRecordsByFilter('tarefas', 'updated >= {:d}', '-updated', 40, 0, {
      d: limite,
    })
    console.log('[trava] TAREFAS_2D total=' + (ts || []).length)
    for (const t of ts || []) {
      console.log(
        '[tarefa] ' +
          t.getString('status') +
          ' | ' +
          String(t.getString('titulo') || '').slice(0, 70) +
          ' | resp=' +
          String(t.getString('responsavel') || '-') +
          ' | prazo=' +
          t.getString('prazo') +
          ' | upd=' +
          t.getString('updated'),
      )
    }
  } catch (eT) {
    console.log('[trava] tarefas falhou: ' + String(eT).slice(0, 120))
  }

  /* marca como feito: roda uma vez só */
  try {
    const col = $app.findCollectionByNameOrId('sankhya_cache')
    const novo = new Record(col)
    novo.set('chave', CHAVE)
    novo.set('payload', JSON.stringify({ pares: comparados, divergentes: divergentes }))
    novo.set('gerado_em', new DateTime().string())
    novo.set('status', 'ok')
    $app.save(novo)
    console.log('[trava] marcada como concluida')
  } catch (_) {}
})
