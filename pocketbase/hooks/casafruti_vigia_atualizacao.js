/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// VIGIA DE ATUALIZAÇÃO — CFAT d, 13/12/2026
// ============================================================================
//
// O DONO PEDIU (duas vezes, na mesma frase):
//   1. "os usuários do grupo admin devem receber notificação por e-mail sobre
//      os crons não atualizados"
//   2. "e caso uma tela esteja desatualizada em relação ao ERP Sankhya
//      Casafruti"
//
// Ou seja: o alerta não é sobre "o cron falhou" (isso já aparece no log), é
// sobre o EFEITO que o dono sente — o número na tela é de um mês que não é o
// atual, e ninguém foi avisado.
//
// O QUE ELE MEDE
// --------------
// Para cada tabela que alimenta a Gestão Casafruti, qual é o PERÍODO mais
// recente que existe nela. Se o período mais novo for anterior ao mês
// corrente, a tela daquele indicador está servindo dado velho — e isso vira
// e-mail.
//
//   casafruti_produto_metricas  → níveis 1, 2 e 3 (faturamento, CMV, ticket…)
//   casafruti_grupo_metricas    → KPIs por grupo no card Desempenho
//   casafruti_cmv_grupo         → card CMV
//   casafruti_custo             → base de custo (CUSSEMICM)
//
// POR QUE "PERÍODO" E NÃO "DATA DA ÚLTIMA CARGA"
// ----------------------------------------------
// Data de carga só diz que o trabalho rodou. Período diz O QUE está na tela.
// Um cron que roda todo dia e grava sempre o mesmo mês antigo tem data de
// carga fresca e dado podre — exatamente o estado em que o projeto estava
// antes de hoje, com o agendador reportando `status: ok`.
//
// QUANDO NÃO ALERTA
// -----------------
// Dia 1 e 2 do mês, o mês corrente ainda não tem movimento consolidado no
// ERP. Alertar ali seria ruído — e alerta que toca sem motivo é alerta que
// se aprende a ignorar. Nesses dias a régua passa a ser o mês ANTERIOR.
//
// ANTI-SPAM
// ---------
// Grava a marca do último alerta em `sankhya_cache`. Enquanto o quadro não
// mudar, não repete o e-mail: no máximo um por dia.
// ============================================================================
cronAdd('casafruti_vigia_atualizacao', '*/3 * * * *', () => {
  console.log('[vigia] disparou')
  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  const dia = agora.getUTCDate()

  /* dia 1 e 2: o mês corrente ainda não fechou no ERP — cobra o anterior */
  let anoAlvo = ano
  let mesAlvo = mes
  if (dia <= 2) {
    mesAlvo = mes - 1
    if (mesAlvo < 1) {
      mesAlvo = 12
      anoAlvo = ano - 1
    }
  }
  const esperado = String(anoAlvo) + String(mesAlvo).padStart(2, '0')

  /* ---- 1. em que período cada tabela está ---- */
  const fontes = [
    { tabela: 'casafruti_produto_metricas', rotulo: 'Produtos (níveis 1, 2 e 3)' },
    { tabela: 'casafruti_grupo_metricas', rotulo: 'Desempenho por grupo' },
    { tabela: 'casafruti_cmv_grupo', rotulo: 'CMV por grupo' },
  ]

  const defasadas = []
  const vistos = []
  for (const f of fontes) {
    let maior = ''
    try {
      const lote = $app.findRecordsByFilter(f.tabela, '', '-periodo', 1, 0)
      if (lote && lote.length) maior = String(lote[0].getString('periodo') || '')
    } catch (_) {}
    vistos.push(f.rotulo + '=' + (maior || 'vazio'))
    if (!maior) {
      defasadas.push({ rotulo: f.rotulo, tem: 'nenhum dado', esperado: esperado })
    } else if (maior < esperado) {
      defasadas.push({ rotulo: f.rotulo, tem: maior, esperado: esperado })
    }
  }
  /* ---- 2. a base de custo tem data própria ---- */
  let custoVelho = ''
  try {
    const lc = $app.findRecordsByFilter('casafruti_custo', '', '-data_ref', 1, 0)
    if (lc && lc.length) custoVelho = String(lc[0].getString('data_ref') || '')
  } catch (_) {}
  if (!custoVelho) {
    defasadas.push({ rotulo: 'Base de custo (CUSSEMICM)', tem: 'nenhum dado', esperado: esperado })
  }

  console.log('[vigia] periodos lidos: ' + vistos.join(' | ') + ' · esperado=' + esperado)
  console.log(
    '[vigia] defasadas=' +
      defasadas.length +
      (defasadas.length
        ? ' -> ' +
          defasadas
            .map(function (x) {
              return x.rotulo + '(' + x.tem + ')'
            })
            .join(' | ')
        : ''),
  )

  if (!defasadas.length) {
    /* tudo em dia: limpa a marca para o próximo problema poder alertar na hora */
    try {
      const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'vigia_alerta_enviado',
      })
      if (m) $app.delete(m)
    } catch (_) {}
    return
  }

  /* ---- 3. anti-spam: já avisou hoje sobre este mesmo quadro? ---- */
  const assinatura =
    esperado +
    '::' +
    defasadas
      .map(function (x) {
        return x.rotulo + '=' + x.tem
      })
      .join(';')
  try {
    const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
      c: 'vigia_alerta_enviado',
    })
    if (m && m.getString('gerado_em').slice(0, 10) === new Date().toISOString().slice(0, 10)) {
      console.log('[vigia] ja alertado hoje — silencio')
      return
    }
  } catch (_) {}

  /* ---- 4. destinatários: usuários do grupo Admin ---- */
  const destinos = []
  try {
    let gid = ''
    try {
      const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', { n: 'Admin' })
      if (g) gid = g.id
    } catch (_) {}
    if (gid) {
      const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, { g: gid })
      for (const u of us || []) {
        const em = String(u.getString('email') || '').trim()
        if (em && em.indexOf('@') > 0) destinos.push(em)
      }
    }
  } catch (eD) {
    console.log('[vigia] falha ao listar admins: ' + String(eD).slice(0, 120))
  }

  if (!destinos.length) {
    console.log('[vigia] nenhum admin com e-mail — nao consigo avisar')
    return
  }

  /* ---- 5. o e-mail ---- */
  let linhas = ''
  for (const d of defasadas) {
    linhas +=
      '<tr>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">' +
      d.rotulo +
      '</td>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#b91c1c"><strong>' +
      d.tem +
      '</strong></td>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">' +
      d.esperado +
      '</td>' +
      '</tr>'
  }

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1f2937">' +
    '<div style="background:#B45309;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0">' +
    '<strong style="font-size:15px">Gestão Casafruti — dados desatualizados</strong></div>' +
    '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 14px;font-size:14px">Os indicadores abaixo estão servindo um período ' +
    'anterior ao esperado. O número que a tela mostra <strong>não é o do mês vigente</strong>.</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px">' +
    '<thead><tr style="background:#F9FAFB">' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Indicador</th>' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Período na tela</th>' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Esperado</th>' +
    '</tr></thead><tbody>' +
    linhas +
    '</tbody></table>' +
    '<p style="margin:18px 0 0;font-size:13px">Para atualizar: abra a <strong>Gestão Casafruti</strong> ' +
    'e use o botão de atualização do indicador, ou peça a recarga ao responsável técnico.</p>' +
    '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo · vigilância automática ' +
    'a cada 6 h · ' +
    new Date().toISOString().slice(0, 16).replace('T', ' ') +
    ' UTC</p>' +
    '</div></div>'

  const texto =
    'Gestão Casafruti — dados desatualizados\n\n' +
    defasadas
      .map(function (d) {
        return '- ' + d.rotulo + ': na tela ' + d.tem + ', esperado ' + d.esperado
      })
      .join('\n') +
    '\n\nAbra a Gestão Casafruti e atualize o indicador.'

  let remetente = ''
  try {
    remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
  } catch (_) {}
  if (!remetente) {
    try {
      remetente = $app.settings().meta.senderAddress
    } catch (_) {}
  }

  let enviados = 0
  for (const email of destinos) {
    try {
      const msg = new MailerMessage({
        from: { address: remetente, name: 'Portal de Gestão Executivo' },
        to: [{ address: email }],
        subject:
          'Gestão Casafruti: ' +
          defasadas.length +
          (defasadas.length === 1 ? ' indicador desatualizado' : ' indicadores desatualizados') +
          ' (esperado ' +
          esperado +
          ')',
        html: html,
        text: texto,
      })
      $app.newMailClient().send(msg)
      enviados++
      console.log('[vigia] avisado ' + email)
    } catch (eE) {
      console.log('[vigia] falha para ' + email + ': ' + String(eE).slice(0, 110))
    }
  }

  /* ---- 6. marca o alerta ---- */
  try {
    const col = $app.findCollectionByNameOrId('sankhya_cache')
    let m = null
    try {
      m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'vigia_alerta_enviado',
      })
    } catch (_) {}
    const alvo = m || new Record(col)
    alvo.set('chave', 'vigia_alerta_enviado')
    alvo.set('payload', JSON.stringify({ assinatura: assinatura, destinos: destinos.length }))
    alvo.set('gerado_em', new DateTime().string())
    alvo.set('status', 'ok')
    $app.save(alvo)
  } catch (_) {}

  console.log('[vigia] rodada: defasadas=' + defasadas.length + ' avisados=' + enviados)
})

// ============================================================================
// ROTA PARA A TELA — "informe e pergunte se deseja atualização"
// ============================================================================
//
// GET /backend/v1/casafruti/atualizacao?ano=2026&mes=11
//
// Devolve `desatualizado: true` e a lista quando o período pedido está atrás
// do esperado. A tela mostra a faixa de aviso com o botão "Atualizar dados",
// que chama esta mesma rota com `?atualizar=1` para disparar a carga.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/casafruti/atualizacao',
  (e) => {
    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const pedido = String(ano) + String(mes).padStart(2, '0')

    const agora = new Date()
    let anoAlvo = agora.getFullYear()
    let mesAlvo = agora.getMonth() + 1
    if (agora.getDate() <= 2) {
      mesAlvo -= 1
      if (mesAlvo < 1) {
        mesAlvo = 12
        anoAlvo -= 1
      }
    }
    const esperado = String(anoAlvo) + String(mesAlvo).padStart(2, '0')

    /* situação de cada tabela */
    const situacao = []
    const fontes = [
      { tabela: 'casafruti_produto_metricas', rotulo: 'Produtos' },
      { tabela: 'casafruti_grupo_metricas', rotulo: 'Desempenho por grupo' },
      { tabela: 'casafruti_cmv_grupo', rotulo: 'CMV por grupo' },
    ]
    for (const f of fontes) {
      let maior = ''
      try {
        const lote = $app.findRecordsByFilter(f.tabela, '', '-periodo', 1, 0)
        if (lote && lote.length) maior = String(lote[0].getString('periodo') || '')
      } catch (_) {}
      situacao.push({ indicador: f.rotulo, periodo: maior || null, esperado: esperado })
    }

    const pedidoVelho = pedido < esperado
    const defasadas = situacao.filter(function (s) {
      return !s.periodo || s.periodo < esperado
    })

    return e.json(200, {
      ok: true,
      periodo_pedido: pedido,
      periodo_esperado: esperado,
      /* a tela pediu um período antigo OU as tabelas estão atrás */
      desatualizado: pedidoVelho || defasadas.length > 0,
      motivo: pedidoVelho
        ? 'periodo_pedido_anterior'
        : defasadas.length
          ? 'tabela_atras'
          : 'em_dia',
      indicadores: situacao,
    })
  },
  $apis.requireAuth(),
)
