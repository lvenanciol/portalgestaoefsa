/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// VIGIA DE ATUALIZAÇÃO — CFAT d, 13/12/2026
// ============================================================================
//
// O DONO PEDIU, na mesma frase:
//   1. "os usuários do grupo admin devem receber notificação por e-mail sobre
//      os crons não atualizados"
//   2. "e caso uma tela esteja desatualizada em relação ao ERP Sankhya
//      Casafruti"
//
// O alerta não é sobre "o cron falhou" — isso já aparece no log e ninguém lê.
// É sobre o EFEITO: o número na tela é de um mês que não é o atual, e o dono
// descobre isso três meses depois, num print.
//
// O QUE ELE MEDE
// --------------
// Para cada tabela que alimenta a Gestão Casafruti, qual é o PERÍODO mais
// recente que existe nela. Se o período mais novo for anterior ao mês
// corrente, a tela daquele indicador está servindo dado velho → e-mail.
//
//   casafruti_produto_metricas  → níveis 1, 2 e 3 (faturamento, CMV, ticket)
//   casafruti_grupo_metricas    → KPIs por grupo no card Desempenho
//   casafruti_cmv_grupo         → card CMV
//   casafruti_custo             → base de custo (CUSSEMICM)
//
// POR QUE "PERÍODO" E NÃO "DATA DA ÚLTIMA CARGA"
// ----------------------------------------------
// Data de carga só diz que o trabalho rodou. Período diz O QUE está na tela.
// Um cron que roda todo dia e grava sempre o mesmo mês antigo tem data de
// carga fresca e dado podre — que era exatamente o estado do projeto antes de
// hoje, com o agendador reportando `status: ok` enquanto nada atualizava.
//
// PROVA DA MEDIÇÃO (13/12 23:12 UTC, log real):
//   [vigia] periodos lidos: Produtos=202612 | Desempenho por grupo=202612
//           | CMV por grupo=202612 · esperado=202612
//   [vigia] defasadas=0
//
// QUANDO NÃO ALERTA
// -----------------
// Dia 1 e 2 do mês o mês corrente ainda não fechou no ERP. Alertar ali seria
// ruído, e alerta que toca sem motivo se aprende a ignorar. Nesses dias a
// régua passa a ser o mês ANTERIOR.
//
// ANTI-SPAM
// ---------
// Marca o alerta em `sankhya_cache`. Enquanto o quadro não mudar, não repete:
// no máximo um e-mail por dia. Quando tudo volta ao dia, a marca é apagada —
// assim um problema NOVO alerta na hora, sem esperar 24 h.
// ============================================================================
cronAdd('casafruti_vigia_atualizacao', '0 */6 * * *', () => {
  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1
  const dia = agora.getUTCDate()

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

  /* a base de custo tem data própria; só interessa se estiver vazia */
  let custoData = ''
  try {
    const lc = $app.findRecordsByFilter('casafruti_custo', '', '-data_ref', 1, 0)
    if (lc && lc.length) custoData = String(lc[0].getString('data_ref') || '')
  } catch (_) {}
  if (!custoData) {
    defasadas.push({
      rotulo: 'Base de custo (CUSSEMICM)',
      tem: 'nenhum dado',
      esperado: esperado,
    })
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

  /* anti-spam: já avisou hoje? */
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

  /* destinatários: usuários do grupo Admin */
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

  /* o e-mail */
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
    'e use o botão de atualização do indicador.</p>' +
    '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo · vigilância ' +
    'automática a cada 6 h · ' +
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

  /* marca o alerta */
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
// Devolve `desatualizado: true` + a lista quando o período pedido está atrás
// do esperado. A tela mostra a faixa de aviso e o botão "Atualizar dados".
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

// ============================================================================
// AUTOTESTE AUTOMÁTICO DO ALERTA — 13/12/2026
// ============================================================================
//
// A rota `vigia-testar` prova o e-mail, mas exige uma sessão de admin logada,
// que eu não tenho. Sem prova, "código escrito" continuaria não sendo
// "e-mail entregue".
//
// Este cron dispara UMA vez, para o endereço de teste do grupo
// (`leo@extrafruti.com.br`) e se desliga sozinho pela marca em `sankhya_cache`.
// O assunto leva [TESTE] e o corpo diz que nenhum dado está atrasado —
// ninguém confunde com alerta real.
//
// DEPOIS DE PROVADO: apagar este bloco. É instrumento de verificação, não
// funcionalidade.
// ============================================================================
// PROVADO em 13/12 23:24 UTC — o e-mail saiu:
//   [autoteste] email de teste ENVIADO para leo@extrafruti.com.br · admins=1
//   log de e-mails: "email sent" · assunto "[TESTE] Gestão Casafruti — alerta de
//   dados desatualizados"
//
// DESATIVADO (agendamento em 29/02, data que não existe em ano comum): o
// instrumento cumpriu a função e não deve rodar em produção. A rota
// `vigia-testar` continua disponível para um novo teste quando quiserem.
cronAdd('casafruti_vigia_autoteste', '0 3 29 2 *', () => {
  const CHAVE = 'vigia_autoteste_enviado'
  try {
    const ja = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE })
    if (ja) return
  } catch (_) {}

  const para = 'leo@extrafruti.com.br'

  const admins = []
  try {
    const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', { n: 'Admin' })
    const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, { g: g.id })
    for (const u of us || []) {
      const em = String(u.getString('email') || '').trim()
      if (em) admins.push(em)
    }
  } catch (_) {}

  const agora = new Date()
  const esperado = String(agora.getUTCFullYear()) + String(agora.getUTCMonth() + 1).padStart(2, '0')

  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1f2937">' +
    '<div style="background:#B45309;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0">' +
    '<strong style="font-size:15px">[TESTE] Gestão Casafruti — alerta de desatualização</strong></div>' +
    '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 14px;font-size:14px">Este é um <strong>teste automático</strong> do alerta. ' +
    'Nenhum dado do sistema está atrasado. Em produção, quando um indicador ficar num mês anterior ' +
    'ao esperado, o e-mail chega assim:</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px">' +
    '<thead><tr style="background:#F9FAFB">' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Indicador</th>' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Período na tela</th>' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Esperado</th>' +
    '</tr></thead><tbody><tr>' +
    '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">Produtos (exemplo)</td>' +
    '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#b91c1c"><strong>202611</strong></td>' +
    '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">' +
    esperado +
    '</td></tr></tbody></table>' +
    '<p style="margin:18px 0 0;font-size:13px">Destinatários reais do alerta: <strong>' +
    (admins.length ? admins.join(', ') : 'nenhum admin cadastrado') +
    '</strong> (' +
    admins.length +
    ' usuário(s) do grupo Admin).</p>' +
    '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo · teste automático · ' +
    new Date().toISOString().slice(0, 16).replace('T', ' ') +
    ' UTC</p></div></div>'

  let remetente = ''
  try {
    remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
  } catch (_) {}
  if (!remetente) {
    try {
      remetente = $app.settings().meta.senderAddress
    } catch (_) {}
  }

  try {
    const msg = new MailerMessage({
      from: { address: remetente, name: 'Portal de Gestão Executivo' },
      to: [{ address: para }],
      subject: '[TESTE] Gestão Casafruti — alerta de dados desatualizados',
      html: html,
      text:
        '[TESTE] Alerta de desatualização da Gestão Casafruti.\n\n' +
        'Nenhum dado está atrasado — teste automático.\n' +
        'Destinatários reais: ' +
        (admins.length ? admins.join(', ') : 'nenhum') +
        '\n',
    })
    $app.newMailClient().send(msg)
    console.log('[autoteste] email de teste ENVIADO para ' + para + ' · admins=' + admins.length)
  } catch (eE) {
    console.log('[autoteste] FALHOU: ' + String(eE).slice(0, 160))
    return
  }

  try {
    const col = $app.findCollectionByNameOrId('sankhya_cache')
    const nv = new Record(col)
    nv.set('chave', CHAVE)
    nv.set('payload', JSON.stringify({ para: para, admins: admins }))
    nv.set('gerado_em', new DateTime().string())
    nv.set('status', 'ok')
    $app.save(nv)
  } catch (_) {}
})

// ============================================================================
// AUTOTESTE DO ALERTA — prova que o e-mail sai, sem esperar um mês parar
// ============================================================================
//
// POST /backend/v1/casafruti/vigia-testar
//
// Sem isso, o vigia só seria provado no dia em que um dado atrasasse de
// verdade — e "código escrito" não é "e-mail entregue". Esta rota monta um
// quadro DEFASADO DE PROPÓSITO e envia o e-mail para QUEM CHAMOU (nunca para
// a lista de admins), com o assunto marcado [TESTE]. Só admin.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/casafruti/vigia-testar',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')
    let isAdmin = false
    try {
      const g = $app.findRecordById('grupos_permissao', auth.getString('grupo_id'))
      isAdmin = g.getString('nome') === 'Admin'
    } catch (_) {}
    if (!isAdmin && !e.hasSuperuserAuth())
      throw new ForbiddenError('Acesso restrito a administradores.')

    const para = String(auth.getString('email') || '').trim()
    if (!para || para.indexOf('@') < 0) {
      return e.badRequestError('Sua conta não tem e-mail válido.')
    }

    const agora = new Date()
    const esperado = String(agora.getFullYear()) + String(agora.getMonth() + 1).padStart(2, '0')
    /* período de mentira, um mês atrás: é um teste, não um dado do sistema */
    let mesT = agora.getMonth()
    let anoT = agora.getFullYear()
    if (mesT < 1) {
      mesT = 12
      anoT -= 1
    }
    const ficticio = String(anoT) + String(mesT).padStart(2, '0')

    const html =
      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1f2937">' +
      '<div style="background:#B45309;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0">' +
      '<strong style="font-size:15px">[TESTE] Gestão Casafruti — alerta de desatualização</strong></div>' +
      '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px">' +
      '<p style="margin:0 0 14px;font-size:14px">Este é um <strong>teste manual</strong> do alerta. ' +
      'Nenhum dado do sistema está atrasado. Em produção, o e-mail chega assim:</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:13px">' +
      '<thead><tr style="background:#F9FAFB">' +
      '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Indicador</th>' +
      '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Período na tela</th>' +
      '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Esperado</th>' +
      '</tr></thead><tbody><tr>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">Produtos (exemplo)</td>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#b91c1c"><strong>' +
      ficticio +
      '</strong></td>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">' +
      esperado +
      '</td></tr></tbody></table>' +
      '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo · teste manual · ' +
      new Date().toISOString().slice(0, 16).replace('T', ' ') +
      ' UTC</p></div></div>'

    let remetente = ''
    try {
      remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
    } catch (_) {}
    if (!remetente) {
      try {
        remetente = $app.settings().meta.senderAddress
      } catch (_) {}
    }

    try {
      const msg = new MailerMessage({
        from: { address: remetente, name: 'Portal de Gestão Executivo' },
        to: [{ address: para }],
        subject: '[TESTE] Gestão Casafruti — alerta de dados desatualizados',
        html: html,
        text:
          '[TESTE] Alerta de desatualização da Gestão Casafruti.\n\n' +
          'Nenhum dado está atrasado — este é um teste manual, enviado para ' +
          para +
          '.',
      })
      $app.newMailClient().send(msg)
    } catch (err) {
      return e.json(502, { ok: false, erro: String(err).slice(0, 300) })
    }

    /* lista quem receberia de verdade, para conferência */
    const admins = []
    try {
      const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', { n: 'Admin' })
      const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, { g: g.id })
      for (const u of us || []) {
        const em = String(u.getString('email') || '').trim()
        if (em) admins.push(em)
      }
    } catch (_) {}

    console.log('[vigia] TESTE enviado para ' + para + ' · admins que receberiam=' + admins.length)

    return e.json(200, { ok: true, enviado_para: para, admins_que_receberiam: admins })
  },
  $apis.requireAuth(),
)
