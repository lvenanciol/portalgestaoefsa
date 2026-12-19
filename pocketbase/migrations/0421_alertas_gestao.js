/// <reference path="../pb_data/types.d.ts" />
/**
 * GESTÃO DE ALERTAS — coleções de configuração (19/12/2026)
 * =======================================================
 * O DONO pediu uma tela "Gestão Alertas" dentro de "Plataforma" para gerir
 * TODOS os crons do sistema: destinatários, intervalos, executar agora,
 * formato (e-mail/WhatsApp).
 *
 * POR QUE PRECISA DE COLEÇÃO
 * Os crons hoje são `cronAdd(...)` no código: para mudar horário ou
 * destinatário é preciso um deploy. A tela transforma isso em DADO:
 *
 *   alertas_crons     — o catálogo de jobs, com o intervalo EFETIVO e a
 *                       situação (ativo/pausado). O `cronAdd` do código
 *                       continua sendo o disparador; esta coleção é a
 *                       CONFIGURAÇÃO que o disparador consulta (override),
 *                       e o registro de quando rodou e como terminou.
 *   alertas_destinos  — quem recebe o quê, por qual canal. Separado do job
 *                       porque o mesmo alerta vai para pessoas diferentes
 *                       em canais diferentes (admin por e-mail, operação
 *                       por WhatsApp).
 *   alertas_envios    — histórico de cada envio: quando, para quem, canal,
 *                       resultado. É o que permite responder "esse alerta
 *                       chegou?" — hoje impossível.
 *
 * PRINCÍPIO DE PROJETO (importante)
 * A configuração NUNCA aumenta o risco: se o registro não existir ou estiver
 * inconsistente, o cron usa o padrão do código. Perder o dado não pode
 * desligar um alerta.
 *
 * REGRAS DE ACESSO
 * Leitura e escrita restritas ao grupo Admin. Nada de `@request.auth.id != ''`
 * (não isola nada — já medido em 13/11). Uso o id literal do grupo Admin em
 * `grupos_permissao`, que é o padrão que as grades já usam.
 */

migrate(
  (app) => {
    const GRUPO_ADMIN_ID = 'shq5ts4dhscdvhx'

    // ---------------------------------------------------------------- crons
    const crons = new Collection({
      type: 'base',
      name: 'alertas_crons',
      fields: [
        {
          name: 'chave',
          type: 'text',
          required: true,
          min: 1,
          max: 120,
          // a MESMA string do cronAdd('...') no hook — é a chave do vínculo
        },
        { name: 'titulo', type: 'text', max: 160 },
        { name: 'descricao', type: 'text', max: 2000 },
        { name: 'hook', type: 'text', max: 160 },
        /**
         * INTERVALO EFETIVO. `padrao_cron` vem do código e é somente leitura
         * na tela (mostra o que o deploy definiu); `cron_ativo` é o override.
         * Vazio = usa o padrão.
         */
        { name: 'padrao_cron', type: 'text', max: 120 },
        { name: 'cron_ativo', type: 'text', max: 120 },
        { name: 'intervalo_humano', type: 'text', max: 120 },
        { name: 'categoria', type: 'text', max: 60 },
        { name: 'critico', type: 'bool' },
        { name: 'ativo', type: 'bool' },
        /** formato padrão do alerta deste job */
        {
          name: 'formato',
          type: 'select',
          maxSelect: 1,
          values: ['email', 'whatsapp', 'ambos', 'nenhum'],
        },
        /** última execução observada e como terminou */
        { name: 'ultima_execucao', type: 'date' },
        { name: 'ultimo_status', type: 'text', max: 40 },
        { name: 'ultima_duracao_ms', type: 'number' },
        { name: 'ultimo_erro', type: 'text', max: 1000 },
        /** quantas vezes falhou seguido — a base do alerta de "quebrado" */
        { name: 'falhas_seguidas', type: 'number' },
        { name: 'ordem', type: 'number' },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_alertas_crons_chave ON alertas_crons (chave)'],
    })
    app.save(crons)

    // ------------------------------------------------------------- destinos
    const destinos = new Collection({
      type: 'base',
      name: 'alertas_destinos',
      fields: [
        { name: 'chave_cron', type: 'text', required: true, max: 120 },
        { name: 'nome', type: 'text', max: 160 },
        { name: 'email', type: 'email' },
        /** E.164 sem '+' ou com '+' — o envio normaliza */
        { name: 'telefone', type: 'text', max: 30 },
        {
          name: 'canal',
          type: 'select',
          maxSelect: 1,
          required: true,
          values: ['email', 'whatsapp'],
        },
        /** admin = recebe tudo do crítico; operacao = só o do dia a dia */
        {
          name: 'papel',
          type: 'select',
          maxSelect: 1,
          values: ['admin', 'operacao', 'gestao'],
        },
        { name: 'ativo', type: 'bool' },
        { name: 'observacao', type: 'text', max: 500 },
      ],
      indexes: ['CREATE INDEX idx_alertas_destinos_cron ON alertas_destinos (chave_cron)'],
    })
    app.save(destinos)

    // --------------------------------------------------------------- envios
    const envios = new Collection({
      type: 'base',
      name: 'alertas_envios',
      fields: [
        { name: 'chave_cron', type: 'text', required: true, max: 120 },
        { name: 'destino', type: 'text', max: 200 },
        {
          name: 'canal',
          type: 'select',
          maxSelect: 1,
          values: ['email', 'whatsapp'],
        },
        { name: 'assunto', type: 'text', max: 300 },
        { name: 'status', type: 'text', max: 40 },
        { name: 'erro', type: 'text', max: 1000 },
        { name: 'duracao_ms', type: 'number' },
        /** quantos itens o alerta carregava (0 = rodou e não achou nada) */
        { name: 'itens', type: 'number' },
      ],
      /**
       * SÓ O ÍNDICE DE `chave_cron`.
       * `created` é campo de sistema e NÃO pode entrar em CREATE INDEX na
       * migration — o PocketBase recusou com "no such column: created" e a
       * migration inteira não foi aplicada. A ordenação por data usa o
       * índice implícito da chave primária, que já é suficiente aqui.
       */
      indexes: ['CREATE INDEX idx_alertas_envios_cron ON alertas_envios (chave_cron)'],
    })
    app.save(envios)

    /**
     * REGRAS — grupo Admin, pelo id literal.
     * `grupo_id` não é expandido em `@request.auth`, então a comparação é
     * contra o id do grupo e não contra o e-mail de ninguém.
     */
    const regraAdmin = '@request.auth.id != "" && @request.auth.grupo_id = "' + GRUPO_ADMIN_ID + '"'

    for (const nome of ['alertas_crons', 'alertas_destinos', 'alertas_envios']) {
      const col = app.findCollectionByNameOrId(nome)
      col.listRule = regraAdmin
      col.viewRule = regraAdmin
      col.createRule = regraAdmin
      col.updateRule = regraAdmin
      col.deleteRule = regraAdmin
      app.save(col)
    }
  },
  (app) => {
    for (const nome of ['alertas_envios', 'alertas_destinos', 'alertas_crons']) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
  },
)
