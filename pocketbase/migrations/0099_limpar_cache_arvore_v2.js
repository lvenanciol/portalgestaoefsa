// ============================================================================
// 0099 — Limpa o cache da árvore de grupos (nova estrutura)
//
// MOTIVO (28/11/2026)
// A rota `grupos-arvore` mudou de arquitetura: antes exigia duas chamadas
// (`nivel=pai` e `nivel=filho&pai=X`) e agora devolve os DOIS níveis numa só,
// trazendo o campo `filhos` — um mapa { codigo_do_pai: [subgrupos] }.
//
// O cache de 12 h guardava o payload ANTIGO, sem `filhos`. A tela abria com
// os pais certos e o duplo clique voltava a bater no backend, exatamente a
// lentidão que a mudança queria eliminar.
//
// REGRA QUE FICA: mudou o FORMATO do payload → limpar a chave na MESMA
// entrega. Cache antigo servindo estrutura nova é defeito silencioso.
//
// Apaga as chaves `casafruti_arv_*` (formato antigo) e `casafruti_arv2_*`
// (formato novo, recalculado agora com `filhos`).
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    for (const padrao of ['casafruti_arv_', 'casafruti_arv2_']) {
      try {
        const registros = app.findRecordsByFilter(
          'sankhya_cache',
          "chave ~ '" + padrao + "'",
          '',
          500,
          0,
        )
        console.log('[0099] ' + padrao + ': ' + (registros ? registros.length : 0))
        for (const r of registros || []) {
          try {
            app.delete(r)
            removidos++
          } catch (_) {}
        }
      } catch (err) {
        console.log('[0099] ' + padrao + ' nada a limpar')
      }
    }
    console.log('[0099] removidos: ' + removidos)
  },
  (app) => {
    console.log('[0099] rollback: cache será recalculado na próxima consulta')
  },
)
