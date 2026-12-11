/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0206 — LIMPEZA DA VALIDAÇÃO DE VISIBILIDADE
// ============================================================================
//
// APAGA tudo que a 0205 criou:
//   · as contas TEMP-VIS-ADMIN e TEMP-VIS-USER (inclusive o registro de auth)
//   · a cotação COT-VIS-TESTE e seus filhos
//
// Nada destas contas pode sobreviver: são credenciais conhecidas para testar
// acesso, e uma conta Admin esquecida é a pior falha de segurança possível.
// ============================================================================
migrate(
  (app) => {
    // cotação de teste e dependentes
    try {
      const cot = app.findFirstRecordByFilter('cotacoes', "numero = 'COT-VIS-TESTE'")
      if (cot) {
        for (const col of [
          'cotacoes_itens',
          'cotacoes_eventos',
          'cotacoes_mensagens',
          'cotacoes_fornecedores',
          'cotacoes_propostas',
        ]) {
          try {
            const filhos = app.findRecordsByFilter(col, 'cotacao_id = {:c}', '', 200, 0, {
              c: cot.id,
            })
            for (const f of filhos) app.delete(f)
          } catch (_) {}
        }
        app.delete(cot)
        console.log('[vis] cotação de teste removida')
      }
    } catch (_e) {
      console.log('[vis] cotação de teste não encontrada')
    }

    // contas temporárias
    for (const email of ['temp.vis.admin@pge.local', 'temp.vis.user@pge.local']) {
      try {
        const u = app.findAuthRecordByEmail('users', email)
        app.delete(u)
        console.log('[vis] conta removida: ' + email)
      } catch (_) {
        console.log('[vis] conta já ausente: ' + email)
      }
    }

    console.log('[vis] limpeza concluída')
  },
  (app) => {
    console.log('[vis] rollback não recria as contas')
  },
)
