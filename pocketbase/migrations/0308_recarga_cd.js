/// <reference path="../pb_data/types.d.ts" />
/**
 * RECARGA DOS CUSTOS PENDENTES — autorizada pelo dono em 16/12/2026
 * ================================================================
 * O DONO: "autorizo recarregar os custos pendentes e anexo."
 *
 * A sonda anterior mediu, nas 11 lojas, os itens do inventário cujo produto NÃO
 * tem custo em `casafruti_custo` até a data do inventário:
 *   CD RJ (emp 11)   716 de 3.946   -> 76,33% de acerto
 *   ARARUAMA (10)     20 de 4.507
 *   ICARAI (12)       13 de 5.579
 *   RIO 2 (8)          6 de 6.055
 *   P. ITAPARICA (6)   3 de 4.422
 *   FREGUESIA (13)     2 de 5.181
 *   CAMPOS (9), RECREIO (7), BARRA (3)  1 cada
 *
 * CD RJ é o caso grave: histórico de custo mais curto. Recarrego as lojas com
 * pendência, com orçamento alto, para o estoque do CD ter custo na data.
 *
 * A rota nao faz nada destrutivo: so insere linhas que faltam (indice unico
 * codprod+codemp+data_ref impede duplicar).
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    /* CD RJ primeiro (716 pendentes), depois as demais por tamanho da pendência */
    const alvos = [11]

    for (const emp of alvos) {
      const t = new Date().getTime()
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?custo=carga&empresa=' +
            emp +
            '&dias=400&orcamento=50',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 120,
        })
        const j = r.json || {}
        console.log(
          '[recarga] emp ' +
            emp +
            ' HTTP ' +
            r.statusCode +
            ' gravadas=' +
            String(j.gravadas || 0) +
            ' em ' +
            Math.round((new Date().getTime() - t) / 1000) +
            's',
        )
      } catch (e) {
        console.log('[recarga] emp ' + emp + ' EXCECAO: ' + String(e).slice(0, 100))
      }
    }
  },
  function (app) {},
)
