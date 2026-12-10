/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 089 — PARCEIROS: campos de origem Sankhya + flag de fornecedor (10/12/2026)
// ============================================================================
//
// PEDIDO DO DONO: "o cadastro de fornecedores deve buscar e listar os
// existentes no banco Sankhya Casafruti por meio da tabela TGFPAR (cron para
// sincronizar diariamente às 01:00 e buscar novos/diferentes cadastros)".
//
// DECISÃO DE ARQUITETURA: NÃO criar coleção `fornecedores`. A coleção
// `parceiros` já existe com `tipo = 'Fornecedor'`, e-mail, WhatsApp,
// documento, centro de resultado e `ativo`. Duas tabelas de fornecedor
// criariam duas verdades — e a cotação já aponta para `parceiros`.
//
// O que falta em `parceiros` para sincronizar com o ERP:
//   · origem_sankhya  — de onde veio (manual, sankhya, outro)
//   · codparc         — CODPARC do TGFPAR (chave da sincronização)
//   · sincronizado_em — quando o cron viu este registro pela última vez
//
// SEM `unique` em codparc nesta migration: o índice único só pode ser criado
// depois que os registros existentes (criados manualmente) tiverem codparc
// nulo — o que já é o caso. Criado abaixo em índice parcial não é suportado
// pelo PocketBase; uso índice único comum, onde NULL é permitido repetido.
// ============================================================================

migrate(
  (app) => {
    const parceiros = app.findCollectionByNameOrId('parceiros')

    // Campos de rastreio da sincronização. Todos anuláveis: os parceiros que
    // já existem (manuais) continuam válidos com codparc nulo.
    try {
      parceiros.fields.add(
        new SelectField({
          name: 'origem_sankhya',
          maxSelect: 1,
          values: ['manual', 'sankhya'],
        }),
      )
    } catch (_) {}

    try {
      parceiros.fields.add(new NumberField({ name: 'codparc', onlyInt: true }))
    } catch (_) {}

    try {
      parceiros.fields.add(new DateField({ name: 'sincronizado_em' }))
    } catch (_) {}

    app.save(parceiros)

    // Índice único em codparc: impede duplicar o mesmo parceiro do ERP quando
    // o cron roda duas vezes. SQLite permite vários NULL em índice único.
    try {
      const colAtual = app.findCollectionByNameOrId('parceiros')
      colAtual.indexes = colAtual.indexes.concat([
        'CREATE UNIQUE INDEX idx_parceiros_codparc ON parceiros (codparc)',
      ])
      app.save(colAtual)
      console.log('[089-parceiros] indice unico codparc criado')
    } catch (e) {
      // Se já existir (migração reaplicada), não falha
      console.log('[089-parceiros] indice codparc: ' + String(e).slice(0, 120))
    }

    // Marca os registros existentes como manuais, para distinguir do que vem
    // do ERP. Só toca em quem ainda não tem origem.
    try {
      app
        .db()
        .newQuery(
          "UPDATE parceiros SET origem_sankhya = 'manual' WHERE origem_sankhya IS NULL OR origem_sankhya = ''",
        )
        .execute()
    } catch (e) {
      console.log('[089-parceiros] backfill origem: ' + String(e).slice(0, 120))
    }

    try {
      const r = app.db().newQuery('SELECT COUNT(*) AS n FROM parceiros').all()
      for (const x of r) console.log('[089-parceiros] parceiros existentes: ' + String(x.get('n')))
    } catch (_) {}

    console.log('[089-parceiros] campos origem_sankhya/codparc/sincronizado_em prontos')
  },

  (app) => {
    try {
      const p = app.findCollectionByNameOrId('parceiros')
      for (const f of ['origem_sankhya', 'codparc', 'sincronizado_em']) {
        try {
          p.fields.removeByName(f)
        } catch (_) {}
      }
      try {
        p.indexes = p.indexes.filter((i) => String(i).indexOf('idx_parceiros_codparc') < 0)
      } catch (_) {}
      app.save(p)
    } catch (_) {}
    console.log('[089-parceiros] rollback concluido')
  },
)
