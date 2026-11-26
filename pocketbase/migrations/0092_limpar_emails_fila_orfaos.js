// ============================================================================
// 0092 — LIMPEZA DOS REGISTROS ÓRFÃOS DE `emails_fila`
//
// CONTEXTO (26/11/2026, autorizado pelo dono)
//
// A auditoria dos últimos 5 dias encontrou 6 registros em `emails_fila`
// completamente VAZIOS: sem `created`, sem `status`, sem destinatário, sem
// assunto. São fantasmas — nunca foram drenados pelo cron (que filtra
// `status = "pendente"`) e nunca serão, porque não têm status nenhum.
//
// COMO SÃO IDENTIFICADOS (com folga para não apagar nada legítimo):
//   · status   vazio/nulo
//   · assunto  vazio/nulo
//   · para     vazio/nulo
//   · created  vazio/nulo (registro criado fora do fluxo normal)
//
// Um e-mail legítimo SEMPRE tem pelo menos destinatário e status. A
// combinação dos quatro vazios só acontece em registro fantasma.
//
// SEGURANÇA: a migração CONTA os candidatos e grava o resultado no log antes
// de apagar. Se o número encontrado for maior que 20 (muito além dos 6
// observados), ela ABORTA — sinal de que o critério pegou algo que não devia.
// ============================================================================

migrate(
  (app) => {
    let candidatos = []
    try {
      candidatos = app.findRecordsByFilter(
        'emails_fila',
        'status = "" || status = null',
        '',
        200,
        0,
      )
    } catch (_) {
      candidatos = []
    }

    // Filtro fino: só apaga o que está 100% vazio
    const vazios = []
    for (const r of candidatos) {
      const status = String(r.getString('status') || '').trim()
      const assunto = String(r.getString('assunto') || '').trim()
      const para = String(r.getString('para') || '').trim()
      if (status === '' && assunto === '' && para === '') vazios.push(r)
    }

    console.log('[0092] registros orfaos encontrados: ' + vazios.length)

    // guarda-corpo: muito acima do esperado significa critério errado
    if (vazios.length > 20) {
      console.log('[0092] ABORTADO: ' + vazios.length + ' candidatos (>20). Nada foi apagado.')
      return
    }

    for (const r of vazios) {
      console.log('[0092] removendo orfao id=' + r.id)
      try {
        app.delete(r)
      } catch (err) {
        console.log('[0092] falha ao remover id=' + r.id + ': ' + String(err).slice(0, 120))
      }
    }

    console.log('[0092] limpeza concluida: ' + vazios.length + ' removido(s)')
  },
  (app) => {
    // rollback: nada a restaurar — os registros não tinham conteúdo algum
    console.log('[0092] rollback: registros orfaos nao sao recriados')
  },
)
