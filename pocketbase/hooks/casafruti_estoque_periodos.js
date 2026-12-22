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

  const out = []
  for (const r of linhas || []) {
    out.push({
      codemp: r.getInt('codemp'),
      periodo: String(r.getString('periodo') || ''),
      data: String(r.get('data_ref') || '').slice(0, 10),
      itens: r.getFloat('itens') || 0,
      valor: r.getFloat('valor') || 0,
      valor_negativo: r.getFloat('valor_negativo') || 0,
      linhas_sem_custo: r.getFloat('linhas_sem_custo') || 0,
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
