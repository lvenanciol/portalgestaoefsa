/// <reference path="../pb_data/types.gs" />
/**
 * LIMPEZA DAS CHAVES ANTIGAS DO CACHE DO ARVORE — 17/12/2026.
 *
 * Autorizado pelo dono (item 2). Sao chaves que o codigo NAO le mais:
 *   · `casafruti_arv_filho_*` e `casafruti_arv_pai_*` (formato anterior, sem
 *     `v11`) — a rota `casafruti_grupos_arvore.js` le `casafruti_arv_v11_*`;
 *   · qualquer `casafruti_arv*` que NAO contenha `_v11_`.
 *
 * O que FICA: todas as `casafruti_arv_v11_*` (as 20 ativas, gravadas pelo cron
 * `casafruti_arv_aquecer`).
 *
 * Seguranca: so apaga chave que comeca com `casafruti_arv` e nao tem `v11`.
 * Nao toca em nenhuma outra chave de `sankhya_cache`.
 *
 * Coleta tudo em memoria ANTES de apagar — apagar dentro do laco de paginacao
 * pula itens, porque a lista desloca a cada exclusao.
 */
migrate(
  function (app) {
    const alvos = []
    let pg = 0
    while (pg < 20) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_arv'", 'chave', 300, 0)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const c = String(r.getString('chave'))
        if (c.indexOf('casafruti_arv') !== 0) continue
        if (c.indexOf('_v11_') >= 0) continue
        if (alvos.indexOf(r.id) < 0) alvos.push(r.id)
      }
      /* como ja apago abaixo, a lista diminui: refaco a leitura do zero */
      if (lote.length < 300) break
      pg++
    }

    /**
     * Apago em blocos, relendo a lista a cada bloco — o mesmo cuidado de
     * "nao apagar DENTRO da paginacao" documentado no projeto.
     */
    let apagados = 0
    const vistos = {}
    for (let volta = 0; volta < 30; volta++) {
      let achou = 0
      let lote = []
      try {
        lote = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_arv'", 'chave', 300, 0)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        const c = String(r.getString('chave'))
        if (c.indexOf('casafruti_arv') !== 0) continue
        if (c.indexOf('_v11_') >= 0) continue
        if (vistos[r.id]) continue
        vistos[r.id] = 1
        try {
          app.delete(r)
          apagados++
          achou++
        } catch (_) {}
      }
      if (!achou) break
    }

    /* quantas ficaram */
    let restam = 0
    let v11 = 0
    try {
      const fim = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_arv'",
        'chave',
        400,
        0,
      )
      for (const r of fim || []) {
        restam++
        if (String(r.getString('chave')).indexOf('_v11_') >= 0) v11++
      }
    } catch (_) {}
    console.log('[LIMPEZA-ARV] apagados=' + apagados + ' restam=' + restam + ' v11=' + v11)
  },
  function (app) {},
)
