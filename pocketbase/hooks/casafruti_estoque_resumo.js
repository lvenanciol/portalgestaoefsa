/// <reference path="../pb_data/types.d.ts" />
/**
 * RESUMO DE ESTOQUE — AGREGADO PRÉ-CALCULADO NA CARGA · 17/12/2026
 * ===============================================================
 * GET /backend/v1/casafruti/estoque-resumo?ano=2026&mes=12
 *
 * O QUE MUDOU (e por quê)
 * -----------------------
 * O DONO autorizou fechar o item (a) da TAREFA CUSTO: o custo nasce em
 * `casafruti_custo`, nunca numa função chamada na leitura.
 *
 * MEDIDO EM 17/12/2026 nas 10 lojas: a tabela `casafruti_estoque_periodo`
 * — que a CARGA já preenche com qtd, custo e valor por produto — está
 * COMPLETA e bate com o que o ERP devolve:
 *
 *   loja 1   local R$ 1.065.893,39 (4.644)  × resumo R$ 1.065.893,13   dif R$ 0,26
 *   loja 3   local R$   636.568,64 (4.317)  × resumo R$   636.568,19   dif R$ 0,45
 *   loja 8   local R$ 1.568.439,15 (6.044)  × resumo R$ 1.568.439,16   dif R$ 0,01
 *   loja 12  local R$ 1.827.579,56 (5.496)  × resumo R$ 1.827.579,15   dif R$ 0,41
 *
 * Mesma contagem de itens nas 10; diferença só de arredondamento de centavo.
 *
 * Então o resumo NÃO precisa mais chamar o ERP: ele soma a tabela local.
 * É mais rápido, não depende da função e — o melhor — fecha com o detalhe
 * por construção, porque é a MESMA fonte.
 *
 * POR QUE NÃO SOMAR TUDO DE UMA VEZ EM JS
 * ---------------------------------------
 * Já medi: agregar ~50 mil linhas no JSVM dá HTTP 504 em 120 s. Por isso a
 * soma é feita EM LOTES DE 1.000 POR LOJA e o progresso é gravado loja a loja.
 * Se a rota for interrompida, o que estava gravado é um valor COMPLETO de uma
 * loja anterior — nunca uma soma parcial de uma loja, que é o defeito que
 * apareceu em 17/12 (loja 1 com R$ 225.511 em vez de R$ 1.065.893).
 *
 * Cada loja tem no máximo ~7 mil linhas, então 12 páginas resolvem.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo',
  (e) => {
    /* só Admin do grupo ou superusuário dispara a remontagem */
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')
    const tipo = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'

    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'colecao de resumo ausente' })

    /**
     * SOMA LOCAL POR LOJA — a fonte é `casafruti_estoque_periodo`, escrita
     * pela carga com qtd × custo na data. Nenhuma chamada ao ERP.
     */
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]
    const PAGINA = 1000
    let gravados = 0
    let total = 0
    let semFonte = 0
    const porLoja = {}

    for (const emp of EMPRESAS) {
      const filtro =
        "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'"
      let soma = 0
      let itens = 0
      let semC = 0
      let dataRef = ''
      let pg = 0
      let completa = true
      while (pg < 12) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            filtro,
            'codprod',
            PAGINA,
            pg * PAGINA,
          )
        } catch (err) {
          completa = false
          break
        }
        if (!lote || !lote.length) break
        for (const r of lote) {
          soma += Number(r.getFloat('valor')) || 0
          itens++
          const qtd = Number(r.getFloat('qtd')) || 0
          const cus = Number(r.getFloat('custo')) || 0
          if (qtd !== 0 && cus <= 0.01) semC++
          if (!dataRef) dataRef = String(r.getString('data_ref') || '')
        }
        if (lote.length < PAGINA) break
        pg++
      }

      /**
       * SÓ GRAVA SE A LEITURA FOI COMPLETA. Loja sem nenhuma linha na tabela
       * local é PULADA — o valor anterior (vindo do ERP) fica preservado, em
       * vez de ser zerado. Melhor um número antigo do que um número errado.
       */
      if (!completa || itens === 0) {
        semFonte++
        continue
      }

      porLoja[emp] = { valor: r2(soma), itens: itens, sem: semC, data: dataRef }
      total += r2(soma)

      try {
        const fRes =
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_resumo', fRes)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', emp)
        alvo.set('periodo', per)
        alvo.set('data_ref', dataRef || '')
        alvo.set('valor', r2(soma))
        alvo.set('itens', itens)
        alvo.set('tipo_estoque', tipo)
        alvo.set('linhas_sem_custo', semC)
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }

    try {
      console.log(
        '[resumo] ' +
          tipo +
          ' gravado=' +
          gravados +
          ' sem_fonte=' +
          semFonte +
          ' total=' +
          r2(total) +
          ' per=' +
          per,
      )
    } catch (_) {}

    return e.json(200, {
      ok: true,
      periodo: per,
      tipo_estoque: tipo,
      gravados: gravados,
      sem_fonte: semFonte,
      valor_total: r2(total),
      lojas: porLoja,
    })
  },
  $apis.requireAuth(),
)
