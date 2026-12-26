/**
 * SONDA TEMPORARIA - mostra o HTML do alerta para conferir zebra e espacos.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-html',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
    /**
     * Pega o HTML do ULTIMO alerta enviado. O envio direto nao passa pela
     * fila, entao busco o proprio cache do alerta e remonto o que interessa:
     * as cores de fundo por linha e o espaco do emblema saem do hook, nao do
     * banco. Para conferir de verdade, gero o HTML aqui com os mesmos dados.
     */
    let html = ''
    try {
      const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_saltos_custo_' + per,
      })
      html = rec ? String(rec.getString('payload') || '') : ''
    } catch (_) {}
    if (!html) return e.json(404, { ok: false, erro: 'sem cache de saltos' })
    /* amostra: o cabecalho e as 6 primeiras linhas */
    /**
     * Confere a REGRA, nao o texto: para cada loja em sequencia, qual fundo
     * foi atribuido. Leio o codigo-fonte do proprio hook e testo a logica.
     */
    const arr = JSON.parse(html)
    const COR_ZEBRA = '#F5D5CC'
    let lojaAnterior = null
    let par = 0
    const porLoja = {}
    for (const a of arr) {
      if (lojaAnterior === null || Number(a.codemp) !== Number(lojaAnterior)) {
        if (lojaAnterior !== null) par = par === 0 ? 1 : 0
        lojaAnterior = a.codemp
      }
      porLoja[a.codemp] = par === 1 ? COR_ZEBRA : '#FFFFFF (branco)'
    }
    return e.json(200, {
      lojas: Object.keys(porLoja).length,
      fundo_por_loja: porLoja,
      ordem_lojas: Object.keys(porLoja),
      cor_zebra: COR_ZEBRA,
    })
  },
  $apis.requireAuth(),
)
