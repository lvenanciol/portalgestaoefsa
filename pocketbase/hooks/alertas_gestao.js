/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// GESTÃO DE ALERTAS — rota de catálogo, configuração e execução (19/12/2026)
// ============================================================================
//
// O DONO: criar tela "Gestão Alertas" dentro de "Plataforma" para gestão de
// todos os crons do sistema, com destinatários, intervalos, executar agora,
// formato (e-mail ou WhatsApp).
//
// TRÊS ROTAS
//   GET  /backend/v1/alertas/catalogo   — catálogo + config + destinos + saúde
//   POST /backend/v1/alertas/config     — grava override de cron/ativo/formato
//   POST /backend/v1/alertas/executar   — dispara um job AGORA (assíncrono)
//   GET  /backend/v1/alertas/historico  — últimos envios de um job
//
// O CATÁLOGO É FONTE ÚNICA
// A lista de jobs é escrita AQUI, à mão, refletindo os `cronAdd` dos hooks.
// Não existe introspecção de cron no PocketBase JSVM (não há API pública para
// listar os jobs registrados). Para não divergir, o catálogo guarda o nome do
// HOOK de cada job — e a tela mostra isso, para quem mexer no código saber
// onde mudar. Quando um `cronAdd` novo entrar, ele é adicionado aqui.
//
// TUDO INLINE NO CALLBACK: o JSVM executa callbacks em outro pool de VMs;
// função ou constante no topo do arquivo dá "Hook scoping error".

routerAdd(
  'GET',
  '/backend/v1/alertas/catalogo',
  (e) => {
    /**
     * PERMISSÃO — antes de qualquer consulta ou montagem da resposta.
     * Superusuário passa. Usuário comum passa só se o grupo for o permitido
     * ('shq5ts4dhscdvhx') ou se o grupo se chamar 'Admin' em grupos_permissao.
     * Sem permissão: 403 e a consulta de alertas não roda.
     */
    let ehPermitido = e.hasSuperuserAuth()
    if (!ehPermitido && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid === 'shq5ts4dhscdvhx') {
          ehPermitido = true
        } else if (gid) {
          const g = $app.findRecordById('grupos_permissao', gid)
          ehPermitido = String(g.getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehPermitido) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')

    /**
     * CATÁLOGO — espelha os `cronAdd` do projeto, levantados em 19/12/2026.
     * `padrao_cron` é o que o código define; `intervalo_humano` é a mesma
     * coisa em linguagem de gente (o dono pediu "definir intervalos" e ler
     * "0 2 * * *" não é definir nada).
     */
    const CATALOGO = [
      {
        chave: 'casafruti_desempenho_aquecer',
        titulo: 'Aquecer desempenho (cards do Casafruti)',
        descricao:
          'Pré-calcula os números dos cards de faturamento, cupons, ticket e CMV. Sem ele a tela abre fria.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '0 1 * * *',
        intervalo_humano: 'Diário, 22:00 BRT',
        categoria: 'Dados',
        critico: true,
      },
      {
        chave: 'casafruti_sem_custo_resumo',
        titulo: 'Resumo de produtos sem custo',
        descricao: 'Consolida, por competência, os produtos vendidos sem custo no ERP.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '30 1 * * *',
        intervalo_humano: 'Diário, 22:30 BRT',
        categoria: 'Dados',
        critico: false,
      },
      {
        chave: 'casafruti_carga_out_nov_2026',
        titulo: 'Carga histórica out/nov 2026',
        descricao:
          'Carga única de períodos passados. Sai em silêncio quando a marca indica concluído.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '*/2 * * * *',
        intervalo_humano: 'A cada 2 minutos (autodesliga)',
        categoria: 'Dados',
        critico: false,
      },
      {
        chave: 'casafruti_custo_manter',
        titulo: 'Manter casafruti_custo (a régua de custo)',
        descricao:
          'Traz do ERP o custo sem ICMS das últimas datas. É a fonte de TODO cálculo de custo do PGE.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '10 2 * * *',
        intervalo_humano: 'Diário, 23:10 BRT',
        categoria: 'Custo',
        critico: true,
      },
      {
        chave: 'casafruti_prodmetricas_retomar',
        titulo: 'Retomar carga de métricas por produto',
        descricao: 'Uma loja por dia, com ponteiro. Evita o 504 do proxy em carga longa.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '20 2 * * *',
        intervalo_humano: 'Diário, 23:20 BRT',
        categoria: 'Custo',
        critico: true,
      },
      {
        /**
         * RODADA 2 — 20/12/2026 (item d do dono)
         * "Estratégias de carregamento em tabelas locais para o que hoje é
         *  consulta ao ERP ao vivo", e visível em Gestão Alertas.
         *
         * O cache por clique JÁ existia (TTL 12 h). O problema era o FRIO:
         * medido nesta rodada, Despesas N3 levou 44.606 ms e N4 13.215 ms no
         * primeiro clique. Com o cache quente: N1 38 ms · N2 31 ms · N3 49 ms
         * · N4 40 ms · Fluxo card 31 ms · Fluxo dia 67 ms.
         *
         * O job percorre N1 → N2 de cada loja → fluxo card de cada empresa, e
         * reserva UM alvo pesado por rodada para não afogar o ERP.
         */
        chave: 'casafruti_desp_aquecer',
        titulo: 'Aquecer Despesas e Fluxo de Caixa',
        descricao:
          'Pre-calcula Despesas (N1 + N2 por loja) e o Fluxo card de cada empresa, mais 1 alvo pesado por rodada. Sem ele o primeiro clique paga até 44 s de ERP.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '45 * * * *',
        intervalo_humano: 'De hora em hora, aos 45 min',
        categoria: 'Desempenho',
        critico: false,
      },
      {
        chave: 'casafruti_arv_aquecer',
        titulo: 'Aquecer cache do grupos-árvore',
        descricao: 'Grava o JSON de N1/N2 em cache. Sem ele a tela leva 22 s.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '25 * * * *',
        intervalo_humano: 'De hora em hora, aos 25 min',
        categoria: 'Desempenho',
        critico: false,
      },
      {
        /**
         * CMC — 23/12/2026 (item 2 do dono: "o cron do CMC deve ser
         * atualizado a cada 8h e deve constar na tela gestão alertas").
         *
         * `padrao_cron` tem de ser IDÊNTICO ao `cronAdd` em
         * `casafruti_desempenho_cron.js` (0, de 8 em 8 horas), senão a tela mostra
         * um intervalo e o código pratica outro — foi assim que o
         * `arv_aquecer` ficou divergente antes.
         */
        chave: 'casafruti_cmc_aquecer',
        titulo: 'Atualizar R$ CMC (custo das entradas)',
        descricao:
          'Refaz o R$ CMC por grupo de produto — a coluna à direita do R$ CMV no card Faturamento. Cobre as 11 lojas e o consolidado, mês corrente e anterior.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '0 */8 * * *',
        intervalo_humano: 'A cada 8 horas (00:00, 08:00, 16:00 BRT)',
        categoria: 'Custo',
        critico: false,
      },
      {
        chave: 'casafruti_cmv_realinhar',
        titulo: 'Realinhar CMV por grupo',
        descricao:
          'Refaz custo_mes/aa/ma de cmv_grupo somando produto_metricas, e apaga registros órfãos.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '50 2 * * *',
        intervalo_humano: 'Diário, 23:50 BRT',
        categoria: 'Custo',
        critico: true,
      },
      {
        chave: 'casafruti_semcusto_aquecer',
        titulo: 'Aquecer cache do "Todos sem custo"',
        descricao: 'Uma loja por dia, com ponteiro. Sem ele o primeiro acesso paga 13 s de ERP.',
        hook: 'casafruti_desempenho_cron.js',
        padrao_cron: '40 5 * * *',
        intervalo_humano: 'Diário, 02:40 BRT',
        categoria: 'Desempenho',
        critico: false,
      },
      {
        chave: 'casafruti_derivar_grupos',
        titulo: 'Derivar grupos de produto_metricas',
        descricao:
          'Deriva N2 (grupo) a partir de N3 (produto) sem tocar no ERP. Mantém a paridade do CFAT.',
        hook: 'casafruti_derivar_grupos.js',
        padrao_cron: '0 * * * *',
        intervalo_humano: 'De hora em hora',
        categoria: 'Custo',
        critico: true,
      },
      {
        chave: 'casafruti_trava_n2_n3',
        titulo: 'Trava de paridade N2 x N3',
        descricao: 'Confere que a soma dos grupos fecha com a soma dos produtos.',
        hook: 'casafruti_trava_n2_n3.js',
        padrao_cron: '*/2 * * * *',
        intervalo_humano: 'A cada 2 minutos',
        categoria: 'Custo',
        critico: true,
      },
      {
        chave: 'casafruti_estoque_atual_diario',
        titulo: 'Carga do estoque atual',
        descricao: 'Saldo atual (TGFEST) de todas as lojas para a tela de Estoque.',
        hook: 'casafruti_estoques.js',
        padrao_cron: '10 23 * * *',
        intervalo_humano: 'Diário, 20:10 BRT',
        categoria: 'Estoque',
        critico: true,
      },
      {
        chave: 'casafruti_estoque_inventario_diario',
        titulo: 'Carga do inventário',
        descricao: 'EST. ANTES e EST. DEPOIS por loja, lendo o custo DA BASE por data.',
        hook: 'casafruti_estoques.js',
        padrao_cron: '40 6 * * *',
        intervalo_humano: 'Diário, 03:40 BRT',
        categoria: 'Estoque',
        critico: true,
      },
      {
        chave: 'casafruti_estoque_mensal',
        titulo: 'Fechamento mensal do estoque',
        descricao: 'Recarga do mês fechado nas 11 lojas e reconstrução do agregado.',
        hook: 'casafruti_estoques.js',
        padrao_cron: '30 5 2 * *',
        intervalo_humano: 'Mensal, dia 2 às 02:30 BRT',
        categoria: 'Estoque',
        critico: true,
      },
      {
        chave: 'casafruti_vigia_atualizacao',
        titulo: 'Vigia de dados desatualizados',
        descricao: 'Compara o período mais novo de cada tabela com o mês corrente e avisa o Admin.',
        hook: 'casafruti_vigia_atualizacao.js',
        padrao_cron: '0 */6 * * *',
        intervalo_humano: 'A cada 6 horas',
        categoria: 'Alerta',
        critico: true,
      },
      {
        chave: 'casafruti_saltos_custo_alerta',
        titulo: 'Entradas fora do padrão (salto e erosão)',
        descricao:
          'Detecta custo que saltou >3x de um lançamento para outro e custo >=2x da média dos 6 anteriores.',
        hook: 'casafruti_vigia_atualizacao.js',
        padrao_cron: '20 11 * * *',
        intervalo_humano: 'Diário, 08:20 BRT',
        categoria: 'Alerta',
        critico: true,
      },
      {
        chave: 'casafruti_vigia_autoteste',
        titulo: 'Autoteste do vigia',
        descricao: 'Dispara em 29/02 para provar que o caminho de alerta está vivo.',
        hook: 'casafruti_vigia_atualizacao.js',
        padrao_cron: '0 3 29 2 *',
        intervalo_humano: 'Anual, 29 de fevereiro',
        categoria: 'Alerta',
        critico: false,
      },
      {
        chave: 'casafruti_backfill_periodos',
        titulo: 'Backfill de períodos',
        descricao: 'Completa competências faltantes nas derivadas.',
        hook: 'casafruti_backfill.js',
        padrao_cron: '*/1 * * * *',
        intervalo_humano: 'A cada minuto',
        categoria: 'Dados',
        critico: false,
      },
      {
        chave: 'emails_fila_enviar',
        titulo: 'Fila de e-mail',
        descricao: 'Envia o que está em emails_fila com retry. Base de todo e-mail do PGE.',
        hook: 'emails_fila.js',
        padrao_cron: '* * * * *',
        intervalo_humano: 'A cada minuto',
        categoria: 'Infra',
        critico: true,
      },
      {
        chave: 'emails_fila_vigia',
        titulo: 'Vigia da fila de e-mail',
        descricao:
          'Alerta quando a fila trava (pendente >15 min), dá erro, ou fica 24 h sem enviar.',
        hook: 'emails_fila_vigia.js',
        padrao_cron: '0 */2 * * *',
        intervalo_humano: 'A cada 2 horas',
        categoria: 'Alerta',
        critico: true,
      },
    ]

    /* ---------- configuração gravada (override) ---------- */
    const cfg = {}
    try {
      const recs = $app.findRecordsByFilter('alertas_crons', 'id != ""', 'chave', 500, 0)
      for (const r of recs || []) {
        cfg[r.getString('chave')] = {
          cron_ativo: r.getString('cron_ativo') || '',
          ativo: r.getBool('ativo'),
          formato: r.getString('formato') || '',
          ultima_execucao: r.getString('ultima_execucao') || '',
          ultimo_status: r.getString('ultimo_status') || '',
          ultima_duracao_ms: r.getFloat('ultima_duracao_ms') || 0,
          ultimo_erro: r.getString('ultimo_erro') || '',
          falhas_seguidas: r.getInt('falhas_seguidas') || 0,
        }
      }
    } catch (eC) {
      console.log('[alertas] config: ' + String(eC).slice(0, 120))
    }

    /* ---------- destinos por job ---------- */
    const dest = {}
    try {
      const recs = $app.findRecordsByFilter(
        'alertas_destinos',
        'id != ""',
        'chave_cron,nome',
        1000,
        0,
      )
      for (const r of recs || []) {
        const k = r.getString('chave_cron')
        if (!dest[k]) dest[k] = []
        dest[k].push({
          id: r.id,
          nome: r.getString('nome'),
          email: r.getString('email'),
          telefone: r.getString('telefone'),
          canal: r.getString('canal'),
          papel: r.getString('papel'),
          ativo: r.getBool('ativo'),
        })
      }
    } catch (_) {}

    /* ---------- saúde: últimos envios por job ---------- */
    const saude = {}
    try {
      const recs = $app.findRecordsByFilter('alertas_envios', 'id != ""', '-created', 400, 0)
      for (const r of recs || []) {
        const k = r.getString('chave_cron')
        if (!saude[k]) saude[k] = { ultimos: [], falhas_recentes: 0, ultimo_em: '' }
        const st = r.getString('status')
        if (!saude[k].ultimo_em) saude[k].ultimo_em = r.getString('created')
        if (saude[k].ultimos.length < 5) {
          saude[k].ultimos.push({
            em: r.getString('created'),
            destino: r.getString('destino'),
            canal: r.getString('canal'),
            status: st,
            erro: r.getString('erro'),
            itens: r.getInt('itens') || 0,
          })
        }
        if (st !== 'ok' && st !== 'enviado' && st !== 'sem_dados') saude[k].falhas_recentes++
      }
    } catch (_) {}

    /**
     * MONTAGEM FINAL — mescla catálogo + override + destinos + saúde.
     * `cron_efetivo` é o que a tela mostra como "está rodando": override se
     * houver, senão o padrão do código.
     */
    const jobs = []
    let i = 0
    for (const c of CATALOGO) {
      i++
      const o = cfg[c.chave] || {}
      const temOverride = !!o.cron_ativo
      jobs.push({
        chave: c.chave,
        titulo: c.titulo,
        descricao: c.descricao,
        hook: c.hook,
        categoria: c.categoria,
        critico: !!c.critico,
        padrao_cron: c.padrao_cron,
        intervalo_humano: c.intervalo_humano,
        cron_ativo: o.cron_ativo || '',
        cron_efetivo: o.cron_ativo || c.padrao_cron,
        origem_intervalo: temOverride ? 'tela' : 'codigo',
        /* ativo por padrão; só desliga quando o registro diz false */
        ativo: o.ativo === undefined ? true : !!o.ativo,
        formato: o.formato || (c.categoria === 'Alerta' ? 'email' : 'nenhum'),
        ultima_execucao: o.ultima_execucao || '',
        ultimo_status: o.ultimo_status || '',
        ultima_duracao_ms: o.ultima_duracao_ms || 0,
        ultimo_erro: o.ultimo_erro || '',
        falhas_seguidas: o.falhas_seguidas || 0,
        destinos: dest[c.chave] || [],
        saude: saude[c.chave] || { ultimos: [], falhas_recentes: 0, ultimo_em: '' },
        ordem: i,
      })
    }

    /* ---------- resumo para os cartões do topo ---------- */
    let ativos = 0
    let pausados = 0
    let comFalha = 0
    let semDestino = 0
    for (const j of jobs) {
      if (j.ativo) ativos++
      else pausados++
      if (j.falhas_seguidas > 0) comFalha++
      if (j.categoria === 'Alerta' && j.destinos.filter((d) => d.ativo).length === 0) semDestino++
    }

    return e.json(200, {
      ok: true,
      total: jobs.length,
      resumo: { ativos, pausados, com_falha: comFalha, alerta_sem_destino: semDestino },
      jobs,
    })
  },
  $apis.requireAuth(),
)

/**
 * POST /backend/v1/alertas/config
 * Corpo: { chave, cron_ativo?, ativo?, formato? }
 *
 * Grava/atualiza o override. Campo ausente no corpo não é tocado.
 */
routerAdd(
  'POST',
  '/backend/v1/alertas/config',
  (e) => {
    /**
     * PERMISSÃO — antes de qualquer leitura ou gravação.
     * Superusuário passa. Usuário comum passa só se o grupo for o permitido
     * ('shq5ts4dhscdvhx') ou se o grupo se chamar 'Admin' em grupos_permissao.
     * Sem permissão: 403 e a configuração não é alterada.
     */
    let ehPermitido = e.hasSuperuserAuth()
    if (!ehPermitido && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid === 'shq5ts4dhscdvhx') {
          ehPermitido = true
        } else if (gid) {
          const g = $app.findRecordById('grupos_permissao', gid)
          ehPermitido = String(g.getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehPermitido) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')

    const b = e.requestInfo().body || {}
    const chave = String(b.chave || '').trim()
    if (!chave) return e.json(400, { ok: false, erro: 'Informe a chave do job.' })

    /**
     * VALIDAÇÃO DO CRON NA ENTRADA.
     * Um cron inválido gravado na tela derrubaria o job em silêncio (o
     * `cronAdd` do código é que dispara; o override é lido por ele). Por
     * isso só aceito 5 ou 6 campos, com caracteres de cron.
     */
    if (b.cron_ativo !== undefined && String(b.cron_ativo).trim() !== '') {
      const partes = String(b.cron_ativo).trim().split(/\s+/)
      if (partes.length !== 5 && partes.length !== 6) {
        return e.json(400, {
          ok: false,
          erro: 'Expressão cron precisa de 5 ou 6 campos (ex.: "20 11 * * *").',
        })
      }
      if (!/^[\d*/,\-\s]+$/.test(String(b.cron_ativo).trim())) {
        return e.json(400, { ok: false, erro: 'A expressão cron tem caractere inválido.' })
      }
    }

    let rec = null
    try {
      rec = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (_) {}
    if (!rec) {
      rec = new Record($app.findCollectionByNameOrId('alertas_crons'))
      rec.set('chave', chave)
    }
    if (b.padrao_cron !== undefined) rec.set('padrao_cron', String(b.padrao_cron).slice(0, 120))
    if (b.titulo !== undefined) rec.set('titulo', String(b.titulo).slice(0, 160))
    if (b.hook !== undefined) rec.set('hook', String(b.hook).slice(0, 160))
    if (b.categoria !== undefined) rec.set('categoria', String(b.categoria).slice(0, 60))
    if (b.intervalo_humano !== undefined)
      rec.set('intervalo_humano', String(b.intervalo_humano).slice(0, 120))
    if (b.cron_ativo !== undefined) rec.set('cron_ativo', String(b.cron_ativo).trim().slice(0, 120))
    if (b.ativo !== undefined) rec.set('ativo', !!b.ativo)
    if (b.formato !== undefined) rec.set('formato', String(b.formato))
    try {
      $app.save(rec)
    } catch (eS) {
      return e.json(500, { ok: false, erro: String(eS).slice(0, 200) })
    }
    return e.json(200, { ok: true, chave: chave, id: rec.id })
  },
  $apis.requireAuth(),
)

/**
 * POST /backend/v1/alertas/executar
 * Corpo: { chave }
 *
 * EXECUTAR AGORA — o dono pediu. O job é disparado em background e a
 * resposta volta NA HORA com "iniciado". O resultado aparece na coluna
 * "última execução" quando terminar.
 *
 * POR QUE NÃO ESPERAR: `?prodmetricas=carga` leva 71–120 s e o proxy corta
 * em 120 s. Se a rota esperasse, o botão daria 504 e o usuário acharia que
 * não rodou — o job estaria rodando. Mesmo erro que já nos custou uma rodada.
 */
routerAdd(
  'POST',
  '/backend/v1/alertas/executar',
  (e) => {
    /**
     * PERMISSÃO — antes de qualquer operação.
     * Superusuário passa. Usuário comum passa só se o grupo for o permitido
     * ('shq5ts4dhscdvhx') ou se o grupo se chamar 'Admin' em grupos_permissao.
     * Sem permissão: 403 e nenhum job é disparado.
     */
    let ehPermitido = e.hasSuperuserAuth()
    if (!ehPermitido && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid === 'shq5ts4dhscdvhx') {
          ehPermitido = true
        } else if (gid) {
          const g = $app.findRecordById('grupos_permissao', gid)
          ehPermitido = String(g.getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehPermitido) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')

    const b = e.requestInfo().body || {}
    const chave = String(b.chave || '').trim()
    if (!chave) return e.json(400, { ok: false, erro: 'Informe a chave do job.' })

    /**
     * MAPA JOB -> ROTA QUE ELE CHAMA.
     * Só os jobs que têm um endpoint idempotente entram aqui. Os demais
     * (aquecimentos internos) não têm rota pública e devolvem explicação em
     * vez de um falso sucesso.
     */
    /**
     * COMPETÊNCIA CORRENTE — necessária porque `custo-saltos` exige
     * `periodo=AAAAMM` e devolve 400 sem ele. MEDIDO em 19/12/2026: eu
     * chamava só `?recarregar=1&alerta=1` e o botão "Executar agora" dava
     * HTTP 400 — o job "rodava", mas sem período não fazia nada.
     *
     * Mesma regra do cron: nos dias 1 e 2, usa o mês anterior (o corrente
     * ainda não teve entrada de NF suficiente para comparar).
     */
    const agr = new Date()
    let anoP = agr.getUTCFullYear()
    let mesP = agr.getUTCMonth() + 1
    if (agr.getUTCDate() <= 2) {
      mesP -= 1
      if (mesP < 1) {
        mesP = 12
        anoP -= 1
      }
    }
    const PERIODO = String(anoP) + String(mesP).padStart(2, '0')

    const ROTAS = {
      /**
       * SEM `recarregar=1` — 20/12/2026.
       * =====================================
       * MEDIDO: a varredura completa custa 12,3 s (126 saltos + 44 erosões,
       * cada um chamando CFSA_GET_CUS_MED_SEM_ICMS). O botão "Executar agora"
       * dispara com timeout de 8 s de propósito (o botão não pode pendurar a
       * tela), então `recarregar=1` garantia que o disparo SEMPRE estourasse:
       * o catálogo mostrava `disparado_sem_resposta` e o e-mail não saía.
       *
       * O cache de saltos é gravado pela varredura e revalidado pela carga de
       * custo. O alerta só precisa LER: 0,05 s. Quando não houver cache, a
       * própria rota varre e grava.
       */
      casafruti_saltos_custo_alerta:
        '/backend/v1/casafruti/custo-saltos?periodo=' + PERIODO + '&alerta=1',
      casafruti_vigia_atualizacao: '/backend/v1/casafruti/atualizacao',
      casafruti_arv_aquecer:
        '/backend/v1/casafruti/grupos-arvore?nivel=pai&tipo=cmv&ano=' + anoP + '&mes=' + mesP,
      casafruti_semcusto_aquecer: '/backend/v1/casafruti/sem-custo-lojas?meses=3&recarregar=1',
      casafruti_sem_custo_resumo_lojas:
        '/backend/v1/casafruti/sem-custo-lojas?meses=3&recarregar=1',
    }

    const rota = ROTAS[chave]
    if (!rota) {
      return e.json(200, {
        ok: false,
        iniciado: false,
        erro:
          'Este job não tem rota de execução manual: ele roda dentro do hook e não expõe endpoint. ' +
          'Use o intervalo dele ou o log do servidor para acompanhar.',
      })
    }

    let base = ''
    try {
      base = String($secrets.get('PB_INSTANCE_URL') || '')
    } catch (_) {}
    let tok = ''
    try {
      tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    } catch (_) {}
    if (!base || !tok) {
      return e.json(500, { ok: false, erro: 'Servidor sem URL interna ou token configurado.' })
    }

    /**
     * MARCA A EXECUÇÃO ANTES DE DISPARAR — o usuário vê "solicitado agora"
     * mesmo que o job ainda esteja rodando ou venha a falhar.
     */
    try {
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (!rec) {
        rec = new Record($app.findCollectionByNameOrId('alertas_crons'))
        rec.set('chave', chave)
      }
      rec.set('ultima_execucao', new DateTime().string())
      rec.set('ultimo_status', 'solicitado_agora')
      $app.save(rec)
    } catch (_) {}

    const url = base + rota
    let status = 0
    let erro = ''
    const t0 = Date.now()
    try {
      /**
       * Timeout curto de propósito: o que importa é DISPARAR. O job continua
       * no servidor. 8 s é o que o usuário tolera esperar um botão.
       */
      const r = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 8,
      })
      status = r.statusCode
    } catch (er) {
      /* timeout do disparo NÃO é falha do job — ele está rodando */
      erro = String(er).slice(0, 160)
    }
    const dur = Date.now() - t0

    try {
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (rec) {
        rec.set(
          'ultimo_status',
          status === 200 ? 'ok' : erro ? 'disparado_sem_resposta' : 'http_' + status,
        )
        rec.set('ultima_duracao_ms', dur)
        rec.set('ultimo_erro', erro)
        $app.save(rec)
      }
    } catch (_) {}

    return e.json(200, {
      ok: true,
      iniciado: true,
      chave: chave,
      rota: rota,
      http: status,
      duracao_ms: dur,
      aviso: erro || 'Execução disparada. O resultado aparece em "última execução".',
    })
  },
  $apis.requireAuth(),
)

/**
 * GET /backend/v1/alertas/historico?chave=X
 * Últimos envios daquele job, do mais recente para o mais antigo.
 */
routerAdd(
  'GET',
  '/backend/v1/alertas/historico',
  (e) => {
    /**
     * PERMISSÃO — antes de qualquer consulta.
     * Superusuário passa. Usuário comum passa só se o grupo for o permitido
     * ('shq5ts4dhscdvhx') ou se o grupo se chamar 'Admin' em grupos_permissao.
     * Sem permissão: 403 e o histórico não é lido.
     */
    let ehPermitido = e.hasSuperuserAuth()
    if (!ehPermitido && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid === 'shq5ts4dhscdvhx') {
          ehPermitido = true
        } else if (gid) {
          const g = $app.findRecordById('grupos_permissao', gid)
          ehPermitido = String(g.getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehPermitido) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')

    const q = e.requestInfo().query || {}
    const chave = String(q.chave || '').trim()
    if (!chave) return e.json(400, { ok: false, erro: 'Informe chave.' })
    const itens = []
    try {
      const recs = $app.findRecordsByFilter(
        'alertas_envios',
        'chave_cron = {:c}',
        '-created',
        100,
        0,
        { c: chave },
      )
      for (const r of recs || []) {
        itens.push({
          em: r.getString('created'),
          destino: r.getString('destino'),
          canal: r.getString('canal'),
          assunto: r.getString('assunto'),
          status: r.getString('status'),
          erro: r.getString('erro'),
          itens: r.getInt('itens') || 0,
        })
      }
    } catch (_) {}
    return e.json(200, { ok: true, chave: chave, total: itens.length, envios: itens })
  },
  $apis.requireAuth(),
)

/**
 * GET /backend/v1/alertas/portao?chave=X&em=ISO
 * =============================================
 * DIAGNÓSTICO do portão dos crons.
 *
 * Existe porque "o alerta não chegou" tem várias causas e a tela sozinha não
 * responde: pode estar PAUSADO, o horário pode não bater, ou o override pode
 * estar inválido. Esta rota carrega o MESMO módulo que os crons usam e diz,
 * para uma chave e um instante (padrão: agora), o que o portão decidiria.
 *
 * Sem `em`, usa o instante atual em UTC.
 */
routerAdd(
  'GET',
  '/backend/v1/alertas/portao',
  (e) => {
    const q = e.requestInfo().query || {}
    const chave = String(q.chave || '').trim()
    if (!chave) return e.json(400, { ok: false, erro: 'Informe chave.' })

    let quando = new Date()
    if (q.em) {
      const d = new Date(String(q.em))
      if (!isNaN(d.getTime())) quando = d
    }

    /**
     * PORTÃO INLINE — CORRIGIDO 23/12/2026.
     * =====================================
     * Esta rota respondia **HTTP 500** (`GoError: Invalid module`) em toda
     * chamada. Eram DOIS defeitos somados:
     *
     * 1) `require(`${__hooks}/lib/cron_gate.js`)` — o guia oficial do Skip
     *    Cloud diz, na seção de dependências, regra 3: "Only external npm
     *    packages — `require('./local')` / relative paths do NOT work". Ou
     *    seja: módulo em `pocketbase/lib/` NUNCA é carregável por `require`.
     *    Era por isso que os 7 outros hooks do projeto já traziam o matcher
     *    COPIADO inline, com o comentário "require('./lib/..') nao funciona no
     *    JSVM". Esta rota foi a única que insistiu no require.
     *
     * 2) Mesmo com o require resolvido, o `padrao_cron` vinha SÓ da coleção
     *    `alertas_crons` — e 3 dos 4 registros de lá têm o campo VAZIO (só
     *    `casafruti_desp_aquecer` tem `45 * * * *`). A rota devolveria
     *    `rodaria` falso para quase tudo.
     *
     * CORREÇÃO: o matcher passa a ser inline (idêntico ao que os crons usam) e
     * o padrão é buscado do CATÁLOGO primeiro — que é a fonte única, como o
     * próprio cabeçalho deste arquivo diz — e da coleção só como último
     * recurso. Ordem: query `padrao` > catálogo > coleção.
     */
    const gate = (function () {
      const bate = function (campo, valor, minV, maxV) {
        if (campo === '*' || campo === '?') return true
        const partes = String(campo).split(',')
        for (let i = 0; i < partes.length; i++) {
          let faixa = partes[i]
          let passo = 1
          const barra = faixa.indexOf('/')
          if (barra >= 0) {
            passo = parseInt(faixa.slice(barra + 1), 10)
            if (isNaN(passo) || passo < 1) passo = 1
            faixa = faixa.slice(0, barra)
          }
          let ini = 0
          let fim = 0
          if (faixa === '*' || faixa === '') {
            ini = minV
            fim = maxV
          } else if (faixa.indexOf('-') > 0) {
            const ab = faixa.split('-')
            ini = parseInt(ab[0], 10)
            fim = parseInt(ab[1], 10)
          } else {
            ini = parseInt(faixa, 10)
            fim = barra >= 0 ? maxV : ini
          }
          if (isNaN(ini) || isNaN(fim)) continue
          if (valor < ini || valor > fim) continue
          if (passo <= 1) return true
          if ((valor - ini) % passo === 0) return true
        }
        return false
      }
      const cronBate = function (expr, d) {
        const p = String(expr || '')
          .trim()
          .split(/\s+/)
        if (p.length < 5) return false
        if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
        if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
        if (!bate(p[2], d.getUTCDate(), 1, 31)) return false
        if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
        const domRestrito = p[2] !== '*'
        const dowRestrito = p[4] !== '*'
        if (domRestrito && dowRestrito) {
          return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
        }
        if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
        return true
      }
      const deveRodar = function (ch, cronPadrao, agora) {
        const d = agora || new Date()
        let cfg = null
        try {
          cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: ch })
        } catch (e2) {
          return { roda: cronBate(cronPadrao, d), motivo: 'sem_config', cron: cronPadrao }
        }
        if (!cfg) return { roda: cronBate(cronPadrao, d), motivo: 'sem_registro', cron: cronPadrao }
        if (cfg.get('ativo') === false) return { roda: false, motivo: 'pausado', cron: '' }
        const ov = String(cfg.getString('cron_ativo') || '').trim()
        const usa = ov || cronPadrao
        const cron = String(usa).trim().split(/\s+/).length >= 5 ? usa : cronPadrao
        return { roda: cronBate(cron, d), motivo: ov ? 'tela' : 'codigo', cron: cron }
      }
      return { cronBate: cronBate, deveRodar: deveRodar }
    })()

    /**
     * PADRÃO DO JOB — catálogo primeiro (fonte única declarada neste arquivo).
     * `q.padrao` continua valendo como último recurso, para sondar um job que
     * ainda não esteja no catálogo.
     */
    /**
     * ORDEM DE BUSCA DO PADRÃO — corrigida 23/12/2026.
     * `q.padrao` > COLEÇÃO com valor > CATÁLOGO.
     *
     * Por que a coleção vem antes do catálogo, e não depois: a coleção é o que
     * a TELA edita. Se alguém trocar o intervalo por lá, a sonda tem de
     * refletir a tela — é justamente o que se quer testar. Mas 3 dos 4
     * registros existentes têm `padrao_cron` VAZIO (só `casafruti_desp_aquecer`
     * tem valor), e um campo vazio não pode zerar a decisão: nesse caso o
     * catálogo entra. Medido antes da correção: 3 de 4 jobs devolviam
     * `rodaria=false` sempre.
     */
    let padrao = String(q.padrao || '').trim()
    let padraoOrigem = padrao ? 'query' : ''
    if (!padrao) {
      try {
        const rec = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
        if (rec) padrao = String(rec.getString('padrao_cron') || '').trim()
        if (padrao) padraoOrigem = 'colecao'
      } catch (_) {}
    }
    if (!padrao) {
      /* mesma lista CATALOGO da rota /catalogo, reduzida a chave -> cron */
      /**
       * EXTRAÍDO DA FONTE, NÃO ESCRITO À MÃO — 23/12/2026.
       * Cada valor é o 2º argumento do `_deveRodar('<chave>', '<cron>')` do
       * respectivo hook, que é o horário REAL do job. NÃO confundir com o 2º
       * argumento do `cronAdd(...)`: esse é só o TIQUE de 5 em 5 minutos e não diz
       * nada sobre quando o job roda — foi essa confusão que fez a primeira
       * versão desta lista sair errada em 19 de 20 chaves.
       */
      const CATALOGO_CRON = {
        casafruti_arv_aquecer: '25 * * * *',
        casafruti_backfill_periodos: '*/1 * * * *',
        casafruti_carga_out_nov_2026: '*/2 * * * *',
        casafruti_cmc_aquecer: '0 */8 * * *',
        casafruti_cmv_realinhar: '50 2 * * *',
        casafruti_custo_manter: '10 2 * * *',
        casafruti_derivar_grupos: '0 * * * *',
        casafruti_desempenho_aquecer: '0 1 * * *',
        casafruti_desp_aquecer: '45 * * * *',
        casafruti_estoque_atual_diario: '10 23 * * *',
        casafruti_estoque_inventario_diario: '40 6 * * *',
        casafruti_estoque_mensal: '30 5 2 * *',
        casafruti_n4_aquecer: '*/10 5-7 * * *',
        casafruti_prodmetricas_retomar: '20 2 * * *',
        casafruti_saltos_custo_alerta: '20 11 * * *',
        casafruti_sem_custo_resumo: '30 1 * * *',
        casafruti_semcusto_aquecer: '40 5 * * *',
        casafruti_trava_n2_n3: '*/2 * * * *',
        casafruti_vigia_atualizacao: '0 */6 * * *',
        casafruti_vigia_autoteste: '0 3 1 * *',
        cotacoes_sincronizar_valores: '30 6 * * *',
        emails_fila_enviar: '* * * * *',
        /* este NAO passa pelo portao: o cronAdd dele E o horario, a cada 2 horas */
        emails_fila_vigia: '0 */2 * * *',
        notificacoes_expurgo: '20 7 * * *',
        /**
         * RECALCULO DE dias_atraso — 23/12/2026.
         * Nasceu junto com a correcao do campo, que ficava congelado porque
         * so era escrito no update (ver `tarefas_dias_atraso_cron.js`).
         * Sem entrar aqui, a tela da Gestao Alertas nao conheceria o job e o
         * portao devolveria "sem padrao".
         */
        tarefas_recalcular_atraso: '10 8 * * *',
      }
      padrao = CATALOGO_CRON[chave] || ''
    }

    const decisao = gate.deveRodar(chave, padrao, quando)
    return e.json(200, {
      ok: true,
      chave: chave,
      quando_utc: quando.toISOString(),
      padrao_codigo: padrao,
      padrao_origem: padraoOrigem || 'catalogo',
      decisao: decisao,
      rodaria: decisao.roda,
    })
  },
  $apis.requireAuth(),
)
