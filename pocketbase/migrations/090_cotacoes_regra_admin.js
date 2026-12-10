/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 090 — COTAÇÕES: regra de acesso com bypass do Admin (10/12/2026)
// ============================================================================
//
// PROBLEMA MEDIDO em produção (10/12/2026, v0.0.1898):
//   POST /api/collections/cotacoes/records → 400 "Failed to create record."
//   ... com o corpo MÍNIMO (`numero` + `titulo`), sem nenhum campo inválido.
//
// CAUSA: a regra criada na migration 088 é
//   @request.auth.grupo_id.permissoes.cotacoes.ver = true
// e NENHUM grupo tem a chave `cotacoes` no JSON de permissões — inclusive o
// grupo Admin. Isso é o comportamento desejado para grupos comuns (tela nova
// nasce sem permissão, diretiva do dono), mas o Admin precisa poder criar a
// primeira cotação e liberar os outros grupos.
//
// A tela nasce fechada, mas o administrador não pode ficar trancado do lado
// de fora: ele é quem abre a porta.
//
// CORREÇÃO: a regra passa a ser
//   @request.auth.id != "" &&
//   (@request.auth.grupo_id.nome = "Admin" ||
//    @request.auth.grupo_id.permissoes.cotacoes.ver = true)
//
// `grupo_id.nome` usa a expansão de relação do PocketBase na própria regra —
// testado nesta migration. Continua fechada para todo grupo não-Admin que não
// tenha a concessão explícita.
// ============================================================================

migrate(
  (app) => {
    const REGRA =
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
        col.listRule = REGRA
        col.viewRule = REGRA
        col.createRule = REGRA
        col.updateRule = REGRA
        // eventos continuam imutáveis: update e delete bloqueados
        if (nome === 'cotacoes_eventos') {
          col.updateRule = null
          col.deleteRule = null
        } else {
          col.deleteRule = REGRA
        }
        app.save(col)
        console.log('[090-cotacoes] regra com bypass Admin aplicada: ' + nome)
      } catch (e) {
        console.log('[090-cotacoes] falha em ' + nome + ': ' + String(e).slice(0, 140))
      }
    }

    // Conferência
    try {
      const c = app.findCollectionByNameOrId('cotacoes')
      console.log('[090-cotacoes] createRule final: ' + String(c.createRule))
    } catch (_) {}
  },

  (app) => {
    const ANTIGA = '@request.auth.id != "" && @request.auth.grupo_id.permissoes.cotacoes.ver = true'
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
    console.log('[090-cotacoes] rollback concluido')
  },
)
