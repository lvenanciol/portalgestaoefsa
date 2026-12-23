/// <reference path="../pb_data/types.d.ts" />
/**
 * PERIODOS DE ESTOQUE E INVENTARIO — TAREFAS INVTR e STOCK, 21/12/2026
 * ===================================================================
 * O DONO pediu, no nivel 1 dos cards Inventario e Estoques, uma coluna
 * "todos" que abre TODOS os periodos da loja (todos os anos), no mesmo
 * layout do N1, uma linha por periodo.
 *
 * A REGRA DA COLUNA (definida pelo dono em 21/12/2026):
 *   TGFCTE.SEQUENCIA = 1  -> ESTOQUE MENSAL        -> card Estoques
 *   TGFCTE.SEQUENCIA > 1  -> CONTAGEM / INVENTARIO -> card Inventario
 *
 * INVENTARIO — le `casafruti_estoque_resumo` (tipo='inventario'), que ja tem
 * uma linha por (loja, competencia) com itens e valor. Leitura de indice.
 *
 * ESTOQUE — o resumo NAO guarda o estoque mensal (so 'inventario' e 'atual'),
 * entao agrego `casafruti_estoque_periodo` com sequencia = 1.
 *
 * DOIS DEFEITOS MEDIDOS na emp 1, em 21/12/2026, que a agregacao evita:
 *  1) A MESMA DATA EM DUAS COMPETENCIAS. A data 2026-11-10 aparece com
 *     4.644 linhas em periodo=202611 E em periodo=202612. Somar as duas
 *     dava 9.150 itens e R$ 2.131.872,90 — o dobro do N1.
 *  2) A COMPETENCIA ERRADA. A de 202612 vale R$ 1.065.936,45 e a de 202611
 *     vale R$ 576.292,71; o N1 do card mostra R$ 576.299,10. A certa e' a
 *     competencia do MES DA DATA.
 * O N1 mostra, por competencia, a contagem MAIS RECENTE daquele mes — e' o
 * mesmo criterio do SQL do card (MAX(DTCONTAGEM) com SEQUENCIA = 1). Entao
 * aqui: agrupo por competencia, pego a maior data dela e somo as linhas
 * dessa (competencia, data), contando cada produto uma vez.
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-periodos', (e) => {
  const auth = e.auth
  if (!auth) return e.unauthorizedError('Autenticacao obrigatoria.')

  const q = e.requestInfo().query || {}
  const tipo = String(q.tipo || 'inventario').trim()
  const empFiltro = String(q.empresa || '').trim()
  const soEmp = /^\d+$/.test(empFiltro)

  /**
   * CACHE QUENTE DO N4, POR (loja, data) — 22/12/2026 (opcao D).
   * Declarado AQUI, fora dos dois ramos, porque o Inventario e o Estoque
   * usam o mesmo mapa. Antes ficava dentro do ramo do Inventario e o ramo
   * do Estoque nao o enxergava (ReferenceError engolido por catch).
   */
  /**
   * ISO (2026-11-30) -> DDMMYYYY (30112026), o formato da chave do cache.
   * Vazio quando a data nao e' ISO — nunca inventa chave.
   */
  const ddmmaaaa = function (iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
    return m ? m[3] + m[2] + m[1] : ''
  }
  const detCache = {}
  try {
    let pc = 0
    while (pc < 40) {
      /**
       * FILTRO EM STRING LITERAL — 22/12/2026.
       * `findRecordsByFilter(col, 'chave ~ {:p}', ...)` NAO faz bind de
       * parametro: a rota lancava e o `catch` mudo deixava `detCache`
       * vazio, entao TODA linha saia com `tem_detalhe: false` (medido).
       */
      const rc = $app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_estoq_p_'",
        'gerado_em',
        500,
        pc * 500,
      )
      if (!rc || !rc.length) break
      for (const c of rc) {
        /**
         * chave: casafruti_estoq_p_<tipo>_<emp>_<AAAAMMDD|auto>_<grupo>
         *
         * `auto` = a chamada nao passou `data_ref` e a rota usou a maior
         * data do periodo. Nesse caso o cache NAO identifica a data, entao
         * ele nao pode servir de prova para nenhuma linha (marcar tudo como
         * quente seria mentir na tela). So' a data explicita conta.
         */
        const k = String(c.getString('chave') || '')
        const mm = k.match(/^casafruti_estoq_p_[a-z]+_([0-9]+)_([0-9]{8})_[0-9]+$/)
        if (mm) detCache[mm[1] + '|' + mm[2]] = 1
      }
      if (rc.length < 500) break
      pc++
    }
  } catch (_) {}

  /* ---------------- INVENTARIO: leitura direta do resumo ---------------- */
  if (tipo === 'inventario') {
    /**
     * FONTE: `casafruti_estoque_hist` — 22/12/2026 (PENDENCIA 2).
     * A tabela antiga (`estoque_resumo`) tem indice unico por competencia e
     * so cabia UMA data por mes; a loja tem contagem no meio do mes e
     * fechamento no fim. O historico guarda uma linha por (loja, data, tipo).
     */
    let filtro = "tipo_estoque = 'contagem'"
    if (soEmp) filtro += ' && codemp = ' + empFiltro
    let linhas = []
    try {
      linhas = $app.findRecordsByFilter(
        'casafruti_estoque_hist',
        filtro,
        'codemp,-data_ref',
        2000,
        0,
      )
    } catch (err) {
      /* ERRO NAO VIRA LISTA VAZIA — varredura item (d), 21/12/2026 */
      try {
        console.log('[periodos] inventario falhou: ' + String(err).slice(0, 160))
      } catch (_) {}
      return e.json(502, { ok: false, erro: 'periodos: ' + String(err) })
    }
    /**
     * ONDE EXISTE DETALHE (N4) — 22/12/2026 (opcao D do dono).
     * =======================================================
     * O N4 le TGFCTE no ERP e funciona em TODA data (medido 22/12 em
     * 2026-09-30, 2026-06-30 e 2025-06-30), mas a PRIMEIRA abertura custa
     * 32-90 s. Abrir uma data que ninguem nunca abriu e' lento — e o dono
     * precisa saber disso ANTES de clicar, nao depois de esperar.
     *
     * Aqui marco `tem_detalhe` por (loja, data): se ja existe resposta em
     * `casafruti_estoque_periodo` E cache quente em `sankhya_cache`, a data
     * abre instantanea. Sem isso a lista mostra a data em cinza com a dica.
     */
    const out = []
    for (const r of linhas || []) {
      const ce = r.getInt('codemp')
      const dt = String(r.get('data_ref') || '').slice(0, 10)
      out.push({
        codemp: ce,
        periodo: String(r.getString('periodo') || ''),
        data: dt,
        itens: r.getFloat('itens') || 0,
        valor: r.getFloat('valor') || 0,
        linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
        /**
         * COLUNAS DO N1 NA LISTA "TODOS" — TAREFA INVTR a, 22/12/2026.
         * ===========================================================
         * O dono: "ao clicar no icone 'todos' a tela que lista todos os
         * inventarios existentes deve exibir todas as colunas do N1 da tela
         * inventarios, ou seja, data, est. antes, est. depois, qtd itens,
         * faltas...".
         *
         * Os campos ja' existiam no detalhe (N2/N3); faltavam AQUI, na rota,
         * porque ela projetava so' itens/valor. Sem projetar, a tela nao tem
         * o que desenhar — nao era problema de layout.
         *
         * `depois` e' derivado da regra do dono (antes + faltas + sobras) e
         * sai calculado do servidor, para a lista e o card nao divergirem.
         */
        estoque_antes: r.getFloat('estoque_antes') || 0,
        faltas: r.getFloat('faltas') || 0,
        sobras: r.getFloat('sobras') || 0,
        ajuste_liquido: r.getFloat('ajuste_liquido') || 0,
        qtd_faltas: r.getFloat('qtd_faltas') || 0,
        qtd_sobras: r.getFloat('qtd_sobras') || 0,
        perc_quebra: r.getFloat('perc_quebra') || 0,
        depois:
          Math.round(
            ((r.getFloat('estoque_antes') || 0) +
              (r.getFloat('faltas') || 0) +
              (r.getFloat('sobras') || 0)) *
              100,
          ) / 100,
        /**
         * true = o N4 abre sem esperar o ERP (cache quente).
         *
         * CUIDADO COM O FORMATO — 22/12/2026: a chave do cache usa
         * **DDMMYYYY** (`casafruti_estoq_p_inventario_1_30112026_10100`),
         * enquanto `data_ref` e' ISO `2026-11-30`. Tirar os hifens do ISO
         * produzia `20261130` e NENHUMA linha casava — foi o que deixou
         * `tem_detalhe` sempre false na primeira tentativa.
         */
        tem_detalhe: !!detCache[String(ce) + '|' + ddmmaaaa(dt)],
      })
    }
    try {
      console.log('[periodos] inventario emp=' + (empFiltro || 'todas') + ' -> ' + out.length)
    } catch (_) {}
    return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
  }

  /* ---------------- ESTOQUE: a mesma fonte do N1 ---------------- */
  /**
   * POR QUE AQUI NAO AGREGO `casafruti_estoque_periodo`
   * ===================================================
   * Eu tentei, e nao fecha com o N1. MEDIDO na emp 1, 21/12/2026:
   *   agregando periodo seq=1 .......... 4.575 itens · R$ 1.065.936,45
   *   o N1 do card Estoques mostra ..... 4.709 itens · R$   576.299,10
   * A tabela local tem a MESMA data em duas competencias e as linhas de
   * seq=1 nao sao a copia de apuracao que o N1 le (o ERP tem 4.709
   * produtos em seq=2 nessa data e 4.644 em seq=1).
   *
   * A fonte que fecha com o N1 e' `casafruti_estoque_resumo`: para a emp 1
   * em 202611 ela guarda 4.709 itens e R$ 576.292,71 — e o N1 mostra
   * R$ 576.299,10 (a diferenca de R$ 6,39 e' o `sem_valor` do rodape).
   *
   * ESCOPO HONESTO: o resumo guarda de 5 a 6 linhas por loja (as
   * competencias que a carga fechou), nao as 28-51 datas que o ERP tem.
   * A lista "todos" mostra o que existe na base, com o tipo de cada linha
   * — nunca inventa periodo. Ampliar a cobertura e' trabalho de CARGA.
   */
  /**
   * `mensal` = SEQ 1 **E SEM SEQ > 1 NA DATA** — TAREFA STOCK b, 22/12/2026.
   * ====================================================================
   * REGRA DO DONO (reafirmada hoje): `SEQUENCIA = 1` = estoque mensal;
   * `SEQUENCIA > 1` = contagem. Mas MEDIDO no ERP: `SEQUENCIA = 1` existe em
   * TODA data, inclusive nas de contagem (a contagem grava o par 1/2).
   *
   * Consequencia medida antes desta correcao: 6 de 12 lojas apareciam no card
   * Estoques com data de CONTAGEM rotulada `mensal` (emp 6 04/12, emp 8 16/12,
   * emp 9 14/12, emp 10 10/12, emp 11 03/12, emp 12 08/12) e o total do card
   * misturava contagem com fechamento.
   *
   * O criterio correto, e' o que a carga passa a gravar: a data e' `mensal`
   * somente quando tem seq = 1 e NAO tem nenhuma linha com seq > 1.
   * Enquanto a carga nova nao roda, o filtro de baixo usa a marca ja' gravada
   * e o cruzamento com `contagem` — assim a lista nunca mostra data de
   * contagem como se fosse fechamento.
   */
  let filtro = "tipo_estoque = 'mensal'"
  if (soEmp) filtro += ' && codemp = ' + empFiltro
  let linhas = []
  try {
    linhas = $app.findRecordsByFilter('casafruti_estoque_hist', filtro, 'codemp,-data_ref', 2000, 0)
  } catch (err) {
    try {
      console.log('[periodos] estoque falhou: ' + String(err).slice(0, 160))
    } catch (_) {}
    return e.json(502, { ok: false, erro: 'periodos estoque: ' + String(err) })
  }

  /**
   * DATAS QUE SAO CONTAGEM — para excluir da lista de `mensal`.
   * Uma data com qualquer linha `contagem` tem seq > 1, logo nao e' fechamento.
   */
  const datasContagem = {}
  try {
    let fc = "tipo_estoque = 'contagem'"
    if (soEmp) fc += ' && codemp = ' + empFiltro
    const lc = $app.findRecordsByFilter('casafruti_estoque_hist', fc, '', 4000, 0)
    for (const rc of lc || []) {
      datasContagem[rc.getInt('codemp') + '|' + String(rc.get('data_ref') || '').slice(0, 10)] =
        true
    }
  } catch (_) {}

  /**
   * ULTIMA COPIA DE CADA MES — TAREFA STOCK c, 22/12/2026.
   * Regra do dono: "se um mesmo mes possuir mais de uma copia de estoque,
   * considere sempre a ultima copia de estoque do mes".
   * `linhas` vem ordenado por codemp e -data_ref (mais recente primeiro),
   * entao a primeira ocorrencia de cada (loja, competencia) e' a ultima
   * copia do mes. As demais sao descartadas.
   */
  const jaVista = {}
  const finais = []
  for (const r of linhas || []) {
    const ce = r.getInt('codemp')
    const dt = String(r.get('data_ref') || '').slice(0, 10)
    /* data com contagem nao e' fechamento mensal */
    if (datasContagem[ce + '|' + dt]) continue
    const per = String(r.getString('periodo') || '')
    const chaveMes = ce + '|' + per
    if (jaVista[chaveMes]) continue
    jaVista[chaveMes] = true
    finais.push(r)
  }
  linhas = finais

  /**
   * VALOR POR (LOJA, COMPETENCIA) — base do M.A e do A.A da lista.
   * Montado das linhas que sobraram (so' fechamento, so' a ultima do mes).
   */
  const valorPorComp = {}
  for (const r of linhas || []) {
    const ce = r.getInt('codemp')
    const per = String(r.getString('periodo') || '')
    valorPorComp[ce + '|' + per] = r.getFloat('valor') || 0
  }
  const compMenos1 = function (per) {
    const s = String(per || '')
    if (s.length !== 6) return ''
    let a = Number(s.slice(0, 4))
    let m = Number(s.slice(4, 6)) - 1
    if (m === 0) {
      m = 12
      a -= 1
    }
    return String(a) + String(m).padStart(2, '0')
  }

  const out = []
  for (const r of linhas || []) {
    const perDoReg = String(r.getString('periodo') || '')
    out.push({
      codemp: r.getInt('codemp'),
      periodo: String(r.getString('periodo') || ''),
      data: String(r.get('data_ref') || '').slice(0, 10),
      itens: r.getFloat('itens') || 0,
      valor: r.getFloat('valor') || 0,
      valor_negativo: r.getFloat('valor_negativo') || 0,
      linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
      /**
       * M.A E A.A NA LISTA "TODOS" — TAREFA STOCK a, 22/12/2026.
       * ======================================================
       * O N1 do card mostra R$ Estoque · R$ Estoque M.A · % Var M.A ·
       * R$ Estoque A.A · % Var A.A. A lista "todos" mostrava so' `valor`.
       *
       * As duas colunas saem do PROPRIO historico, cada uma na sua
       * competencia: M.A = competencia anterior; A.A = mesmo mes do ano
       * anterior. `null` quando nao existe a competencia — a tela mostra
       * "—" em vez de zero, que seria mentira.
       */
      valor_ma: valorPorComp[r.getInt('codemp') + '|' + compMenos1(perDoReg)],
      valor_aa: valorPorComp[r.getInt('codemp') + '|' + String(Number(perDoReg) - 100)],
      origem: String(r.getString('tipo_estoque') || ''),
      /** idem: true = N4 abre instantaneo (cache quente) — 22/12/2026 */
      tem_detalhe:
        !!detCache[
          String(r.getInt('codemp')) + '|' + ddmmaaaa(String(r.get('data_ref') || '').slice(0, 10))
        ],
    })
  }

  try {
    console.log('[periodos] estoque emp=' + (empFiltro || 'todas') + ' -> ' + out.length)
  } catch (_) {}

  return e.json(200, { ok: true, tipo: tipo, total: out.length, periodos: out })
})
