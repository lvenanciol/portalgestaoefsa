// ============================================================================
// 0098 — Limpa o cache dos produtos de grupo
//
// MOTIVO (28/11/2026)
// A rota `grupo-produtos` passou a devolver campos novos que a tela usa nos
// itens 1.1 e 2.1 do dono: `custo_medio_mes`, `venda_media_mes`, `qtd_mes` e
// os equivalentes de A.A e M.A.
//
// O cache de 12 h guarda o payload ANTIGO, sem esses campos — a tela abriria
// com "—" nas colunas novas e o dono reportaria como defeito. Como o payload
// mudou de formato, o cache tem de ser descartado junto com a mudança.
//
// REGRA QUE FICA: mudou o formato do payload → limpar a chave na MESMA
// entrega. Cache antigo servindo campo novo é bug silencioso.
//
// Apaga APENAS as chaves `casafruti_gp_*`.
// ============================================================================

migrate(
  (app) => {
    let removidos = 0
    try {
      const registros = app.findRecordsByFilter(
        'sankhya_cache',
        "chave ~ 'casafruti_gp_'",
        '',
        500,
        0,
      )
      console.log('[0098] chaves de produtos: ' + (registros ? registros.length : 0))
      for (const r of registros || []) {
        try {
          app.delete(r)
          removidos++
        } catch (_) {}
      }
    } catch (err) {
      console.log('[0098] nada a limpar')
    }
    console.log('[0098] removidos: ' + removidos)
  },
  (app) => {
    console.log('[0098] rollback: cache será recalculado na próxima consulta')
  },
)
