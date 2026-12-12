/// <reference path="../pb_data/types.d.ts" />
/**
 * RESUMO DE ESTOQUE POR EMPRESA E PERÍODO — 07/12/2026
 * ===================================================
 * GET /backend/v1/casafruti/estoque-resumo?ano=2026&mes=11
 *
 * Soma `casafruti_estoque_periodo` (o detalhe por produto) em UMA linha por
 * empresa e grava em `casafruti_estoque_resumo`.
 *
 * POR QUE ASSIM
 * -------------
 * O card somava ~52 mil linhas a cada abertura. Isso exigia dezenas de
 * chamadas paginadas e, passado o limite da instância, a soma parava pela
 * metade — o A.A de nov/26 aparecia como R$ 1,8 Mi contra R$ 11,8 Mi reais.
 *
 * Somando UMA vez aqui, o card lê ~15 linhas e nunca mais trunca.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo',
  (e) => {
    // Após o requireAuth: só Admin do grupo ou superusuário dispara o cálculo pesado.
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
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')

    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'coleção de resumo não existe' })

    /**
     * UMA LEITURA POR EMPRESA, para a soma nunca passar do teto de páginas.
     * Cada empresa tem no máximo ~7 mil linhas — cabe em 8 páginas de 1.000.
     */
    const EMPRESAS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    const porEmp = {}
    let linhasLidas = 0
    try {
      const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const base = String($secrets.get('PB_INSTANCE_URL') || '')
      for (const em of EMPRESAS) {
        const filtro = encodeURIComponent('periodo="' + per + '" && codemp=' + em)
        let pg = 1
        while (pg <= 10) {
          const r = $http.send({
            url:
              base +
              '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
              pg +
              '&fields=valor,data_ref&filter=' +
              filtro,
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 60,
          })
          const itens = (r.json && r.json.items) || []
          if (!itens.length) break
          if (!porEmp[em]) porEmp[em] = { valor: 0, itens: 0, data: itens[0].data_ref || null }
          for (const it of itens) {
            porEmp[em].valor += Number(it.valor) || 0
            porEmp[em].itens += 1
            linhasLidas++
          }
          if (itens.length < 1000) break
          pg++
        }
      }
    } catch (err) {
      return e.json(502, { ok: false, erro: String(err).slice(0, 150) })
    }

    /** grava o resumo */
    let gravados = 0
    let total = 0
    for (const em of Object.keys(porEmp)) {
      const d = porEmp[em]
      const valor = Math.round(d.valor * 100) / 100
      total += valor
      try {
        const filtro =
          "periodo = '" + per + "' && codemp = " + em + " && tipo_estoque = 'inventario'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_resumo', filtro)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', Number(em))
        alvo.set('periodo', per)
        alvo.set('data_ref', d.data || '')
        alvo.set('valor', valor)
        alvo.set('itens', d.itens)
        alvo.set('tipo_estoque', 'inventario')
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      empresas: Object.keys(porEmp).length,
      linhas_lidas: linhasLidas,
      gravados: gravados,
      valor_total: Math.round(total * 100) / 100,
    })
  },
  $apis.requireAuth(),
)
