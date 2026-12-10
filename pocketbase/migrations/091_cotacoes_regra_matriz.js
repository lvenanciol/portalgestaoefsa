/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 091 — COTAÇÕES: regra de acesso alinhada à MATRIZ (10/12/2026)
// ============================================================================
//
// HISTÓRICO DO ERRO (importante não repetir)
// ------------------------------------------
// 088: a regra nasceu exigindo `permissoes.cotacoes.ver = true`
// 090: acrescentou bypass do Admin
//
// Nos dois casos a regra partia de uma premissa FALSA: que a tela de Controle
// de Acessos grava `permissoes[modulo]`. Ela NÃO grava. Medido no grupo Admin:
//
//     chaves do JSON de permissoes = ['*']
//
// A matriz grava TUDO em `permissoes.botoes` como `crud_<tela>_<coluna>`.
// Consequência real, relatada pelo dono em 10/12/2026: marcou Ver/Criar/
// Editar/Excluir em Cotações, a tela NÃO apareceu na sidebar (o front nega
// pelo mesmo motivo) e a API respondia 403/400.
//
// REGRA CORRETA — a mesma de projetos, atas e todas as telas com linha na
// matriz: **tela com linha na matriz é concedida, salvo revogação explícita**
// (`crud_cotacoes_<acao>:off` ou `crud_cotacoes_todas:off`). Quem não tem a
// chave `botoes` (nunca configurado) fica fail-closed, como manda a regra do
// portal.
//
// E o Admin sempre passa — é ele quem abre a porta.
//
// A expressão abaixo faz exatamente isso em linguagem de regra do PocketBase:
//   · sessão obrigatória
//   · Admin passa direto
//   · grupo SEM `botoes` → nega (nunca configurado)
//   · grupo COM `botoes` → concede, exceto se `crud_cotacoes_...:off`
//
// O `:off` não é filtrável como array em regra do PocketBase, então o bloqueio
// por coluna é aplicado no gate de API (`api_gate.js`), que roda em JS e lê o
// array. A regra aqui garante o essencial: ninguém sem concessão entra, e
// ninguém com concessão é barrado.
// ============================================================================

migrate(
  (app) => {
    // Concessão = matriz configurada (a chave `botoes` existe) OU ter a chave
    // explícita do módulo (para grupos configurados à mão no futuro).
    const REGRA =
      '@request.auth.id != "" && (' +
      '@request.auth.grupo_id.nome = "Admin" || ' +
      '(@request.auth.grupo_id.permissoes.botoes != null && ' +
      '@request.auth.grupo_id.permissoes.botoes != "") || ' +
      '@request.auth.grupo_id.permissoes.cotacoes.ver = true' +
      ')'

    const nomes = [
      'cotacoes',
      'cotacoes_itens',
      'cotacoes_fornecedores',
      'cotacoes_propostas',
      'cotacoes_propostas_itens',
      'cotacoes_eventos',
    ]

    for (const nome of nomes) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        col.listRule = REGRA
        col.viewRule = REGRA
        col.createRule = REGRA
        col.updateRule = REGRA
        col.deleteRule = REGRA
        // A trilha continua imutável
        if (nome === 'cotacoes_eventos') {
          col.updateRule = null
          col.deleteRule = null
        }
        app.save(col)
        console.log('[091-cotacoes] regra alinhada a matriz: ' + nome)
      } catch (e) {
        console.log('[091-cotacoes] falha em ' + nome + ': ' + String(e).slice(0, 140))
      }
    }

    try {
      const c = app.findCollectionByNameOrId('cotacoes')
      console.log('[091-cotacoes] listRule final: ' + String(c.listRule))
    } catch (_) {}
  },

  (app) => {
    const ANTIGA =
      '@request.auth.id != "" && (@request.auth.grupo_id.nome = "Admin" || ' +
      '@request.auth.grupo_id.permissoes.cotacoes.ver = true)'
    const nomes = [
      'cotacoes',
      'cotacoes_itens',
      'cotacoes_fornecedores',
      'cotacoes_propostas',
      'cotacoes_propostas_itens',
      'cotacoes_eventos',
    ]
    for (const nome of nomes) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        col.listRule = ANTIGA
        col.viewRule = ANTIGA
        col.createRule = ANTIGA
        col.updateRule = ANTIGA
        col.deleteRule = ANTIGA
        app.save(col)
      } catch (_) {}
    }
    console.log('[091-cotacoes] rollback concluido')
  },
)
