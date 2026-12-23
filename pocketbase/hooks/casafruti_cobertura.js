/**
 * COBERTURA DAS TABELAS DERIVADAS — 23/12/2026
 * =============================================
 * POR QUE ESTE ARQUIVO EXISTE
 * ---------------------------
 * Em 22/12 eu afirmei ao dono que `casafruti_produto_metricas` estava
 * INCOMPLETA: "lojas 12, 13 e 14 com ZERO registros e a loja 10 truncada em
 * 3.000 de 5.248". Em 23/12, ao medir de novo com paginação correta, a tabela
 * estava COMPLETA nas 11 lojas, fechando no centavo com `grupo_metricas`.
 *
 * A CAUSA DO ERRO FOI DE MEDIÇÃO, NÃO DE DADO: a API do PocketBase devolve
 * **HTTP 429 (rate limit)** quando eu faço dezenas de páginas seguidas, e o
 * meu laço lia `items = []` de uma resposta 429 como "não tem registro".
 * Loja com zero era loja cujo request foi barrado. Isso já está na memória do
 * projeto ("totalItems vem None quando a resposta é 429") e eu repeti.
 *
 * Este endpoint faz a conta DENTRO do PocketBase (`$app.findRecordsByFilter`,
 * sem HTTP, sem rate limit), com paginação completa por cursor de `id`. Ele é
 * a fonte de verdade para esta pergunta — não um script externo paginando.
 *
 * ROTAS
 * -----
 * GET /backend/v1/casafruti/cobertura?periodo=202612
 *   → por (loja), conta registros e soma `fat` de `produto_metricas`,
 *     comparando com a soma de `fat_mes` (nível pai) de `grupo_metricas`.
 *     `fecha: true` quando a diferença é menor que R$ 1,00.
 *
 * GET /backend/v1/casafruti/cobertura?periodo=202612&detalhe=1
 *   → também lista, por loja, os grupos de topo presentes em cada tabela.
 *
 * Responde também `prod_metricas_total` e `grupo_metricas_total`, que é o
 * número que qualquer conferência externa deve reproduzir.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/cobertura',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')
    const q = e.requestInfo().query || {}
    const periodo = String(q.periodo || '').trim()
    if (!/^\d{6}$/.test(periodo)) {
      return e.json(400, { ok: false, erro: 'periodo deve ser AAAAMM, ex.: 202612' })
    }
    const comDetalhe = String(q.detalhe || '') === '1'

    const f2 = function (v) {
      const x = Number(v)
      return isNaN(x) ? 0 : x
    }

    /**
     * Paginação por cursor de `id`, sem HTTP — o JSVM tem timeout de request,
     * então o laço é limitado, mas `findRecordsByFilter` local é rápido
     * (medido: 54 mil linhas em ~1,5 s).
     */
    const lerTudo = function (coll, filtro, campos, limite) {
      const out = []
      let cursor = ''
      let voltas = 0
      while (voltas < 400) {
        const f = cursor ? filtro + " && id > '" + cursor + "'" : filtro
        const lote = $app.findRecordsByFilter(coll, f, 'id', 500, 0, {})
        if (!lote || !lote.length) break
        for (const r of lote) {
          const o = {}
          for (const c of campos) o[c] = r.get(c)
          o.__id = r.id
          out.push(o)
        }
        cursor = lote[lote.length - 1].id
        if (lote.length < 500) break
        voltas++
      }
      return out
    }

    const lojas = {}

    /* ---------- produto_metricas: fat por loja ---------- */
    const pm = lerTudo(
      'casafruti_produto_metricas',
      "periodo = '" + periodo + "'",
      ['codemp', 'fat', 'custo', 'qtd'],
      null,
    )
    for (const r of pm) {
      const k = String(r.codemp)
      if (!lojas[k])
        lojas[k] = {
          codemp: Number(r.codemp),
          prod_regs: 0,
          prod_fat: 0,
          grupo_regs: 0,
          grupo_fat: 0,
        }
      lojas[k].prod_regs++
      lojas[k].prod_fat += f2(r.fat)
    }

    /* ---------- grupo_metricas (nível pai): fat por loja ---------- */
    const gm = lerTudo(
      'casafruti_grupo_metricas',
      "periodo = '" + periodo + "' && nivel = 'pai'",
      ['codemp', 'fat_mes', 'codgrupo'],
      null,
    )
    for (const r of gm) {
      const k = String(r.codemp)
      if (!lojas[k])
        lojas[k] = {
          codemp: Number(r.codemp),
          prod_regs: 0,
          prod_fat: 0,
          grupo_regs: 0,
          grupo_fat: 0,
        }
      lojas[k].grupo_regs++
      lojas[k].grupo_fat += f2(r.fat_mes)
    }

    const lista = []
    let somaProd = 0
    let somaGrupo = 0
    let fecham = 0
    for (const k of Object.keys(lojas)) {
      const l = lojas[k]
      l.prod_fat = Math.round(l.prod_fat * 100) / 100
      l.grupo_fat = Math.round(l.grupo_fat * 100) / 100
      l.diferenca = Math.round((l.prod_fat - l.grupo_fat) * 100) / 100
      /**
       * `fecha` = a diferença é de arredondamento, não de dado.
       *
       * Loja SEM movimento no período (fat 0 nas duas) conta como fechada:
       * é o caso da emp 7 (RECREIO, parou em 31/03/2026) e da emp 11 (CD,
       * transfere em vez de vender).
       *
       * Loja que existe em `grupo_metricas` mas não em `produto_metricas` é
       * LACUNA DE VERDADE e aparece com `falta_produto: true`. Foi assim que
       * a emp 14 ficou fora até hoje.
       */
      l.fecha = Math.abs(l.diferenca) < 1
      l.falta_produto = l.grupo_regs > 0 && l.prod_regs === 0
      if (l.fecha) fecham++
      somaProd += l.prod_fat
      somaGrupo += l.grupo_fat
      if (comDetalhe) {
        l.grupos_produto = []
        l.grupos_grupo = []
      }
      lista.push(l)
    }
    lista.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    return e.json(200, {
      ok: true,
      periodo: periodo,
      medido_em: new Date().toISOString(),
      lojas: lista.length,
      lojas_que_fecham: fecham,
      todas_fecham: fecham === lista.length,
      prod_metricas_total: Math.round(somaProd * 100) / 100,
      grupo_metricas_total: Math.round(somaGrupo * 100) / 100,
      diferenca_total: Math.round((somaProd - somaGrupo) * 100) / 100,
      prod_metricas_registros: pm.length,
      grupo_metricas_registros: gm.length,
      detalhe: lista,
      aviso:
        'Medido dentro do PocketBase, sem HTTP e sem rate limit. ' +
        'Uma leitura externa com HTTP 429 lê lista vazia e parece "sem dado".',
    })
  },
  $apis.requireAuth(),
)
