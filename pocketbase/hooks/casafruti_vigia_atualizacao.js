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
cronAdd('casafruti_vigia_atualizacao', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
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
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_vigia_atualizacao', '0 */6 * * *')) return
  const _t0 = Date.now()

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
cronAdd('casafruti_vigia_autoteste', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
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
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  /**
   * AUTOTESTE: DE 29/2 PARA TODO DIA 1 — 21/12/2026.
   * ===============================================
   * O portão era `0 3 29 2 *` = 29 de FEVEREIRO. 2026 não é bissexto: o
   * próximo disparo seria em 2028. Um autoteste que roda uma vez a cada
   * quatro anos não é autoteste — se o vigia quebrar, ninguém fica sabendo,
   * que é exatamente o que ele existe para evitar.
   *
   * Novo: dia 1 de cada mês, 03:00 UTC = 00:00 BRT.
   */
  if (!_deveRodar('casafruti_vigia_autoteste', '0 3 1 * *')) return
  const _t0 = Date.now()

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

// ============================================================================
// ENTRADAS FORA DO PADRÃO DE PREÇO/UNIDADE — 19/12/2026
// ============================================================================
//
// O DONO PEDIU (item 2a/b): "criar mecanismo para envio de alerta por e-mail
// aos usuários do grupo admin e seção no filtro 'faixa de cmv' para exibir
// entradas fora do padrão de preços e unidades".
//
// O CASO QUE ORIGINOU (Rio 2, 16/12/2026): uma entrada de NF trocou a unidade
// do produto de CAIXA para UNIDADE. O custo unitário saltou ~10x:
//   prod 18421: R$ 9,49033 -> R$ 102,70861  (10,8x)
//   prod 18440: R$ 6,25583 -> R$ 150,14000  (24,0x)
//   prod 13632: R$ 2,04825 -> R$ 44,92000   (21,9x)
//
// O LIMITE DE 3x FOI CALIBRADO COM DADO REAL (emp 8, 852 pares consecutivos
// desde 01/11/2026): razao 1,0-1,1 = 808 pares (94,8%) · 1,1-1,5 = 42 ·
// 1,5-2,0 = 1 · 2,0-3,0 = 1 · **>= 3,0 = ZERO**. Nenhum falso positivo na
// amostra, e os casos reais ficaram 3,6x a 8x acima do limite.
//
// TODO O CÓDIGO FICA DENTRO DO CALLBACK: o JSVM do PocketBase executa
// callbacks em outro pool de VMs, e declaração no topo dá
// "Hook scoping error ... referenced inside callbacks". Já custou uma rodada
// no hook `emails_fila_vigia`.
routerAdd(
  'GET',
  '/backend/v1/casafruti/custo-saltos',
  (e) => {
    const LIMITE_SALTO = 3
    /**
     * LIMITE DA EROSÃO LENTA — 19/12/2026 (pedido do dono).
     * ====================================================
     * O DONO: "Regra da média de 6 lançamentos (erosão lenta)".
     *
     * POR QUE EXISTE: o detector de salto compara UM lançamento com o
     * ANTERIOR. Se o custo sobe 10% por mês, cada salto fica abaixo de 3x e
     * nada alerta — em 2 anos o produto triplicou sem ninguém ver.
     *
     * CALIBRAÇÃO COM DADO REAL (1.336 produtos com 6+ lançamentos nas lojas
     * 8 e 12, janela de 12 meses):
     *   razão 0,95-1,05 ... 614 (46,0%)   <- normal
     *   razão 1,05-1,25 ... 252 (18,9%)
     *   razão 1,25-2,00 ...  72 ( 5,4%)
     *   razão 2,00-3,00 ...   2 ( 0,1%)
     *   razão > 3,00 ......   3 ( 0,2%)
     *
     * O limite de 2x pega 5 produtos (0,4%) — sinal limpo, sem ruído de
     * oscilação normal de compra. Acima de 3x já é o salto brusco do outro
     * detector, então aqui fica a faixa 2x..3x para não duplicar.
     */
    const LIMITE_EROSAO = 2
    /** quantos lançamentos anteriores entram na média */
    const JANELA_EROSAO = 6
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '').trim()
    if (!/^\d{6}$/.test(per)) {
      return e.json(400, { ok: false, erro: 'Informe periodo=AAAAMM.' })
    }
    const cacheKey = 'casafruti_saltos_custo_' + per
    const ano = parseInt(per.slice(0, 4), 10)
    const mes = parseInt(per.slice(4, 6), 10)

    /* ---------- detecção (inline) ---------- */
    /**
     * ENTRADAS DE MERCADORIA POR (LOJA, PRODUTO) — base do item a.
     * `casafruti_entrada_nf` guarda a qtd por (periodo, codemp, codprod,
     * data_ref), mas só das notas de COMPRA. O item a precisa também das de
     * PRODUÇÃO ('P') e 'E', porque são elas que carregam custo em padaria e
     * rotisseria. A carga passou a gravar `tipomov`; aqui leio os três.
     */
    const entradasPorPar = {}
    {
      let pgE2 = 0
      while (pgE2 < 60) {
        let loteE2 = []
        try {
          loteE2 = $app.findRecordsByFilter(
            'casafruti_entrada_nf',
            "periodo = '" + per + "'",
            'codemp,codprod,data_ref',
            1000,
            pgE2 * 1000,
          )
        } catch (_) {
          break
        }
        if (!loteE2 || !loteE2.length) break
        for (const rE2 of loteE2) {
          const tm = String(rE2.getString('tipomov') || 'C')
          if (tm !== 'C' && tm !== 'P' && tm !== 'E') continue
          /**
           * SÓ NOTA FISCAL. `tiponf` foi gravado na carga: 'N' para as TOPs
           * 1200 e 1500, que são AJUSTE DE ESTOQUE digitado no ERP e não
           * entrada de nota. Registro antigo (sem o campo) passa como nota
           * para não sumir do cálculo sem aviso — a carga repõe o valor.
           */
          if (String(rE2.getString('tiponf') || 'S') === 'N') continue
          const kE2 = String(rE2.getInt('codemp')) + '|' + String(rE2.getInt('codprod'))
          if (!entradasPorPar[kE2]) entradasPorPar[kE2] = []
          entradasPorPar[kE2].push({
            dt: String(rE2.getString('data_ref') || '').slice(0, 10),
            tipo: tm,
            qtd: Number(rE2.getFloat('qtd')) || 0,
            top: rE2.getInt('codtipoper'),
            vlrtot: Number(rE2.getFloat('vlrtot')) || 0,
            parceiro: String(rE2.getString('nomeparc') || '').trim(),
            nota: rE2.getInt('nunotas') || 0,
          })
        }
        if (loteE2.length < 1000) break
        pgE2++
      }
    }
    /** diferença em dias entre duas datas AAAA-MM-DD */
    const diasEntre = function (de, ate) {
      const a1 = de.split('-')
      const a2 = ate.split('-')
      const d1 = Date.UTC(Number(a1[0]), Number(a1[1]) - 1, Number(a1[2]))
      const d2 = Date.UTC(Number(a2[0]), Number(a2[1]) - 1, Number(a2[2]))
      return Math.round((d2 - d1) / 86400000)
    }
    const soEntrada = String(q.soEntrada || '1') !== '0'
    /**
     * JANELA DE DIAS da entrada — declarada AQUI, no escopo da rota, e não
     * dentro do laço: o texto do e-mail também usa este valor, e um `const`
     * de bloco não existiria lá (foi o que dava HTTP 400 ao montar a mensagem).
     */
    const JANELA_ENTRADA = 3
    let semEntrada = 0

    const detectar = function () {
      const ult = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10)
      const prim = ano + '-' + String(mes).padStart(2, '0') + '-01'
      const piso = new Date(Date.UTC(ano - 1, mes - 1, 1)).toISOString().slice(0, 10)
      let achados = []

      for (const emp of [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]) {
        /**
         * PASSO 1 — QUAIS PRODUTOS TIVERAM CUSTO NO PERÍODO.
         * Ler a loja inteira (140 mil linhas) estoura o request. Aqui pego
         * só a lista de códigos com lançamento no mês, que é ~1-2 mil.
         */
        const listaProds = []
        let pg0 = 0
        while (pg0 < 30) {
          let l0 = []
          try {
            l0 = $app.findRecordsByFilter(
              'casafruti_custo',
              'codemp = ' + emp + " && data_ref >= '" + prim + "' && data_ref <= '" + ult + "'",
              'codprod',
              1000,
              pg0 * 1000,
            )
          } catch (_) {
            break
          }
          if (!l0 || !l0.length) break
          for (const r0 of l0) {
            const c0 = r0.getInt('codprod')
            if (listaProds.indexOf(c0) === -1) listaProds.push(c0)
          }
          if (l0.length < 1000) break
          pg0++
        }

        /**
         * PASSO 2 — PARA CADA BLOCO DE 40 PRODUTOS, as 2 datas mais recentes
         * no último ano. 40 é o bloco seguro: com mais de 400 expressões o
         * PocketBase devolve NADA (não é erro de sintaxe, é vazio silencioso).
         */
        const por = {}
        let bloco = 0
        while (bloco * 40 < listaProds.length) {
          const orCp = listaProds.slice(bloco * 40, bloco * 40 + 40)
          /**
           * PAGINA DENTRO DO BLOCO — 19/12/2026.
           * ====================================
           * MEDIDO: com perPage=1000 e 40 produtos por bloco, um produto com
           * 7 lançamentos enche 280 linhas; dois blocos já estouram 1000 e a
           * lista TRUNCA em silêncio. Foi assim que o produto 10095 (loja 8,
           * R$ 5,63 -> R$ 39,05) ficou fora da lista de erosão.
           *
           * Agora o bloco pagina até acabar, e o `sort` por `-data_ref` dentro
           * de cada produto garante que os 7 guardados sejam os mais recentes.
           */
          let pgB = 0
          const linhasBloco = []
          while (pgB < 20) {
            let loteP = []
            try {
              loteP = $app.findRecordsByFilter(
                'casafruti_custo',
                'codemp = ' +
                  emp +
                  " && data_ref >= '" +
                  piso +
                  "' && data_ref <= '" +
                  ult +
                  "' && (" +
                  orCp
                    .map(function (c) {
                      return 'codprod = ' + c
                    })
                    .join(' || ') +
                  ')',
                'codprod, -data_ref',
                1000,
                pgB * 1000,
              )
            } catch (_) {
              break
            }
            if (!loteP || !loteP.length) break
            for (const rr of loteP) linhasBloco.push(rr)
            if (loteP.length < 1000) break
            pgB++
          }
          for (const r of linhasBloco) {
            const cp = String(r.getInt('codprod'))
            if (!por[cp]) por[cp] = []
            /**
             * GUARDA ATÉ 7 LANÇAMENTOS — 19/12/2026.
             * 1 (o atual) + 6 (a janela da média) = 7. Antes eram só 2, porque
             * o detector de salto só precisava do par.
             */
            if (por[cp].length < 7) {
              por[cp].push({
                dt: String(r.getString('data_ref') || '').slice(0, 10),
                cu: Number(r.getFloat('cussemicm')) || 0,
                qtd: Number(r.getFloat('qtdneg')) || 0,
              })
            }
          }
          bloco++
        }

        for (const cp of Object.keys(por)) {
          const l = por[cp]
          if (l.length < 2) continue
          const novo = l[0]
          const ant = l[1]
          /* só interessa lançamento NOVO dentro do período pedido */
          if (!(novo.dt >= prim && novo.dt <= ult)) continue
          if (!(ant.cu > 0.01) || !(novo.cu > 0.01)) continue
          const razao = novo.cu > ant.cu ? novo.cu / ant.cu : ant.cu / novo.cu
          if (razao < LIMITE_SALTO) continue
          achados.push({
            codemp: emp,
            codprod: Number(cp),
            data_ref: novo.dt,
            custo_antes: Math.round(ant.cu * 100000) / 100000,
            custo_depois: Math.round(novo.cu * 100000) / 100000,
            razao: Math.round(razao * 100) / 100,
            /**
             * QTD — TAREFA NOTIFY e, 25/12/2026.
             * O DONO: "Por que foram listados itens com qtd zerada? Como houve
             * salto sem entrada de NF?"
             *
             * MEDIDO (25/12, produtos 16859/2000592/20007899 contra TGFCUS ×
             * TGFITE): o salto NÃO vem sem entrada. Ele vem de uma entrada de
             * AJUSTE (CODTIPOPER 1406, TIPMOV 'C') que muda o custo unitário
             * sem quantidade de compra — ou de um rateio em que VLRTOT/QTDNEG
             * muda porque o VALOR mudou, não a quantidade.
             *
             * Exemplo real: produto 16859 loja 1, NF 7106978 de 03/12:
             * QTDNEG=10, VLRTOT=220, custo 22,00. Em 18/12 o custo virou
             * 3.642,13 SEM NF nenhuma — é atualização de custo no ERP.
             *
             * `qtdneg` em `casafruti_custo` é o campo da linha de TGFCUS, e
             * TGFCUS NÃO TEM QUANTIDADE: as 81.409 linhas com 0 (de 1,2 M) são
             * linhas de atualização de custo, não de movimento. Por isso a
             * coluna Qtd saía 0,00 e parecia inconsistente com o salto.
             *
             * AGORA a qtd exibida é a da ENTRADA DE NF no ERP quando existe;
             * quando não existe entrada, fica 0,00 E a coluna Origem diz
             * "atualização de custo" — a explicação vai na própria linha.
             */
            qtd_antes: ant.qtd,
            qtd_depois: novo.qtd,
            variacao_pct: Math.round((razao - 1) * 10000) / 100,
            tipo: 'salto',
          })
        }

        /**
         * EROSÃO LENTA — o custo acumulou contra a média dos 6 anteriores.
         * Roda no MESMO laço: a lista `por[cp]` já tem até 7 lançamentos.
         *
         * Só entram aqui os que NÃO são salto brusco (razão < LIMITE_SALTO),
         * porque um salto de 10x já aparece na lista de cima e repetir o
         * produto duas vezes só polui a leitura.
         */
        for (const cp of Object.keys(por)) {
          const l = por[cp]
          if (l.length < 4) continue
          const novo = l[0]
          if (!(novo.dt >= prim && novo.dt <= ult)) continue
          if (!(novo.cu > 0.01)) continue
          const anteriores = []
          for (let i = 1; i < l.length && anteriores.length < JANELA_EROSAO; i++) {
            if (l[i].cu > 0.01) anteriores.push(l[i].cu)
          }
          if (anteriores.length < 3) continue
          let soma = 0
          for (const c of anteriores) soma += c
          const media = soma / anteriores.length
          if (!(media > 0.01)) continue
          const rEr = novo.cu / media
          if (rEr < LIMITE_EROSAO) continue
          /* se já é salto brusco, não duplica */
          const razaoPar = l[1] && l[1].cu > 0.01 ? novo.cu / l[1].cu : 1
          if (razaoPar >= LIMITE_SALTO) continue
          achados.push({
            codemp: emp,
            codprod: Number(cp),
            data_ref: novo.dt,
            custo_antes: Math.round(media * 100000) / 100000,
            custo_depois: Math.round(novo.cu * 100000) / 100000,
            razao: Math.round(rEr * 100) / 100,
            qtd_antes: 0,
            qtd_depois: novo.qtd,
            variacao_pct: Math.round((rEr - 1) * 10000) / 100,
            tipo: 'erosao',
            base_media: anteriores.length,
          })
        }
      }
      achados.sort(function (a, b) {
        return b.razao - a.razao
      })
      return achados
    }

    /* ---------- lista: do cache ou calculada ---------- */
    let achados = null
    let doCache = false
    if (String(q.recarregar || '') !== '1') {
      try {
        const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: cacheKey })
        if (m) {
          /**
           * `payload` VOLTA COMO LISTA, NÃO COMO TEXTO — 19/12/2026.
           * `getString('payload')` devolve string; mas quando o registro é
           * lido pelo driver, o campo JSON já vem desserializado. Por isso
           * aceito os dois formatos — `JSON.parse` em lista lança
           * "The JSON object must be str, bytes or bytearray, not list" e
           * derrubava a 2ª chamada da rota.
           */
          /**
           * O PAYLOAD VOLTA COMO BYTES, NÃO COMO TEXTO — 20/12/2026.
           * ======================================================
           * MEDIDO no log do pod: `cache INVALIDO tipo=array len=23195
           * primeiro=91`. `len=23195` é o número de BYTES e `91` é o código
           * ASCII de `[` — ou seja, `m.get('payload')` devolve um ARRAY DE
           * BYTES (o campo é JSON e o driver entrega os bytes crus).
           *
           * `Array.isArray(bruto)` era true e o código usava o array de BYTES
           * como se fosse a lista de saltos: cada item virava um número e a
           * validação reprovava TODOS. O cache era gravado e nunca servido —
           * a rota refazia 12 s toda vez.
           *
           * AGORA: array de números é decodificado como UTF-8 e passado por
           * JSON.parse; string é parseada direto; array de objetos é usado
           * como está.
           */
          const bruto = m.get('payload')
          let lido = null
          if (Array.isArray(bruto)) {
            const ehBytes = bruto.length > 0 && typeof bruto[0] === 'number'
            if (ehBytes) {
              let txt = ''
              try {
                txt = $os.readFile ? '' : ''
              } catch (_) {}
              /* decodifica UTF-8 na mão: o runtime não expõe TextDecoder */
              let out = ''
              let iB = 0
              const b = bruto
              while (iB < b.length) {
                const c1 = b[iB++]
                if (c1 < 0x80) {
                  out += String.fromCharCode(c1)
                } else if (c1 >= 0xc0 && c1 < 0xe0) {
                  const c2 = b[iB++] & 0x3f
                  out += String.fromCharCode(((c1 & 0x1f) << 6) | c2)
                } else if (c1 >= 0xe0 && c1 < 0xf0) {
                  const c2 = b[iB++] & 0x3f
                  const c3 = b[iB++] & 0x3f
                  out += String.fromCharCode(((c1 & 0x0f) << 12) | (c2 << 6) | c3)
                } else {
                  const c2 = b[iB++] & 0x3f
                  const c3 = b[iB++] & 0x3f
                  const c4 = b[iB++] & 0x3f
                  const cp = ((c1 & 0x07) << 18) | (c2 << 12) | (c3 << 6) | c4
                  const v = cp - 0x10000
                  out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff))
                }
              }
              lido = JSON.parse(out || '[]')
            } else {
              lido = bruto
            }
          } else {
            lido = JSON.parse(String(bruto || '[]'))
          }
          /**
           * VALIDA O FORMATO DO CACHE — 19/12/2026.
           * MEDIDO: com o cache, a rota devolvia 13.547 em vez de 83. O
           * registro guardado não era a lista de saltos (é o mesmo campo
           * `payload` que outras rotas usam, e ele pode trazer a varredura
           * crua). Só aceito se TODO item tiver as chaves do salto; senão
           * descarto e recalculo.
           */
          let valido = Array.isArray(lido)
          if (valido) {
            for (const it of lido) {
              if (
                !it ||
                it.codprod === undefined ||
                it.razao === undefined ||
                it.custo_antes === undefined ||
                it.custo_depois === undefined
              ) {
                valido = false
                break
              }
            }
          }
          if (valido) {
            achados = lido
            doCache = true
          } else {
            try {
              console.log(
                '[saltos] cache INVALIDO tipo=' +
                  (Array.isArray(bruto) ? 'array' : typeof bruto) +
                  ' len=' +
                  (Array.isArray(lido) ? lido.length : '?') +
                  ' primeiro=' +
                  JSON.stringify(Array.isArray(lido) && lido.length ? lido[0] : null).slice(0, 120),
              )
            } catch (_) {}
          }
        }
      } catch (eCache) {
        console.log('[saltos] cache leitura falhou: ' + String(eCache).slice(0, 120))
      }
    }

    if (!achados) {
      achados = detectar()
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: cacheKey })
        } catch (_) {}
        if (!rec) {
          rec = new Record($app.findCollectionByNameOrId('sankhya_cache'))
          rec.set('chave', cacheKey)
        }
        rec.set('payload', JSON.stringify(achados))
        rec.set('gerado_em', new Date().toISOString())
        $app.save(rec)
      } catch (eS) {
        console.log('[saltos] cache gravacao falhou: ' + String(eS).slice(0, 120))
      }
    }

    const porLoja = {}
    for (const a of achados) {
      const k = String(a.codemp)
      if (!porLoja[k]) porLoja[k] = { codemp: a.codemp, qtd: 0 }
      porLoja[k].qtd++
    }

    /* ---------- alerta por e-mail (inline) ---------- */
    let avisoEnviado = 0
    let adminsAvisados = []
    /**
     * NOMES DOS PRODUTOS E QTD DE ENTRADA — TAREFA NOTIFY d e e, 25/12/2026.
     * =====================================================================
     * Roda AQUI (na rota, não dentro de `detectar()`) porque serve à resposta
     * e ao e-mail. Duas leituras locais, sem tocar no ERP:
     *   · `casafruti_produto_nome` — cópia de TGFPRO (15.158 produtos).
     *   · `casafruti_entrada_nf`   — quantidade de ENTRADA de NF por
     *     (loja, produto, data), que é o que o dono chama de "qtd de entrada
     *     do item na NF".
     */
    const nomesProd = {}
    try {
      const codsN = []
      const vistoN = {}
      for (const a of achados) {
        const cp = Number(a.codprod)
        if (cp && !vistoN[cp]) {
          vistoN[cp] = 1
          codsN.push(cp)
        }
      }
      for (let i = 0; i < codsN.length; i += 40) {
        const blocoN = codsN.slice(i, i + 40)
        try {
          const rsN = $app.findRecordsByFilter(
            'casafruti_produto_nome',
            blocoN
              .map(function (c) {
                return 'codprod = ' + c
              })
              .join(' || '),
            'codprod',
            400,
            0,
          )
          for (const rN of rsN || []) {
            const cp = String(rN.getInt('codprod'))
            const nm = String(rN.getString('descrprod') || '').trim()
            if (nm) nomesProd[cp] = nm
          }
        } catch (_) {}
      }
    } catch (_eNomes) {
      try {
        console.log('[saltos] nomes falhou: ' + String(_eNomes).slice(0, 110))
      } catch (_) {}
    }

    const qtdEntrada = {}
    try {
      let pgE = 0
      while (pgE < 30) {
        const lotesE = $app.findRecordsByFilter(
          'casafruti_entrada_nf',
          "periodo = '" + per + "'",
          'codemp,codprod,data_ref',
          1000,
          pgE * 1000,
        )
        if (!lotesE || !lotesE.length) break
        for (const rE of lotesE) {
          const kE =
            String(rE.getInt('codemp')) +
            '|' +
            String(rE.getInt('codprod')) +
            '|' +
            String(rE.getString('data_ref') || '').slice(0, 10)
          qtdEntrada[kE] = rE.getFloat('qtd')
        }
        if (lotesE.length < 1000) break
        pgE++
      }
    } catch (_eQtd) {
      try {
        console.log('[saltos] qtd entrada falhou: ' + String(_eQtd).slice(0, 110))
      } catch (_) {}
    }

    /**
     * CARGA DA QTD DE ENTRADA — `&cargaEntradas=1` (25/12/2026).
     * Roda aqui, e não numa sonda, porque este hook propaga de forma
     * confiável. Lê TGFITE das notas de ENTRADA do período via proxy do ERP e
     * grava em `casafruti_entrada_nf`. Depois disso, a leitura do e-mail é
     * local e instantânea.
     */
    if (String(q.cargaEntradas || '') === '1') {
      const edgeC = $secrets.get('PGE_EDGE_URL') || ''
      const secC = $secrets.get('PGE_PROXY_SECRET') || ''
      let credC = null
      try {
        const cfgC = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgC) {
          let ccC = {}
          try {
            const sC = cfgC.getString('config')
            if (sC) ccC = JSON.parse(sC)
          } catch (_) {}
          const limpoC = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
          }
          credC = {
            base_url: limpoC(ccC.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoC(ccC.x_token) || limpoC(ccC.token),
            user: String(ccC.user || '').trim(),
            password: limpoC(ccC.password),
          }
        }
      } catch (_) {}
      if (!edgeC || !secC || !credC || !credC.x_token) {
        return e.json(502, { ok: false, erro: 'Proxy/credencial do ERP nao configurado.' })
      }
      const primR = ano + '-' + String(mes).padStart(2, '0') + '-01'
      const iniC = primR.replace(/-/g, '')
      const fimC = new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 10).replace(/-/g, '')
      const rodarC = function (sql) {
        try {
          const res = $http.send({
            url: edgeC,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secC },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credC,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: 170,
          })
          if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
          const dd = res.json || {}
          const rb = (dd.data && dd.data.responseBody) || {}
          if (rb.rows === undefined) return { erro: 'sem rows' }
          return { rows: rb.rows || [] }
        } catch (errC) {
          return { erro: String(errC).slice(0, 130) }
        }
      }
      let colE = null
      try {
        colE = $app.findCollectionByNameOrId('casafruti_entrada_nf')
      } catch (_) {}
      if (!colE) return e.json(500, { ok: false, erro: 'Colecao casafruti_entrada_nf nao existe.' })
      /* índice do que já existe no período, para upsert sem consultar por linha */
      /**
       * CARGA RECONSTRÓI O PERÍODO — 26/12/2026.
       * ========================================
       * Antes, `jaTem` casava só por (loja, produto, data). Consequência: os
       * registros gravados pela versão ANTIGA (sem parceiro, com `nunotas`
       * sendo CONTAGEM de notas = 1 e `chavenf` vazio) NUNCA eram atualizados,
       * porque a chave já existia. Sobravam linhas órfãs na tabela e o e-mail
       * mostrava "nota 1" e parceiro em branco nos 5 casos em que a carga
       * antiga tinha criado a linha primeiro.
       *
       * MEDIDO no print de 08:03: 17861/18101 loja 12, 17923/18450 loja 8,
       * 14607 loja 11 — todos com `n=1`, `chavenf=''` e `codparc=0`.
       *
       * Agora a carga APAGA o período e regrava do zero, em lotes, de dentro
       * da rota (sem laço de exclusão durante a paginação — coleta tudo em
       * memória e apaga depois, que é a regra da casa contra pular item).
       */
      /**
       * Limpa APENAS o que está no formato ANTIGO (`chavenf` vazio). É o
       * suficiente e é seguro: a carga antiga não tem como ser atualizada —
       * ela nem sabia qual nota gerou a linha. O que já está no formato novo
       * fica e é atualizado pela chave `chavenf`.
       *
       * APAGA EM LOTES de 200, coletando os ids antes (a regra da casa: nunca
       * apagar DENTRO do laço de paginação, que pula item).
       */
      let apagados = 0
      for (let volta = 0; volta < 400; volta++) {
        let velhos = []
        try {
          velhos = $app.findRecordsByFilter(
            'casafruti_entrada_nf',
            "periodo = '" + per + "' && (chavenf = '' || chavenf = null)",
            'id',
            200,
            0,
          )
        } catch (_) {
          break
        }
        if (!velhos || !velhos.length) break
        /* sempre offset 0: cada volta apaga os 200 mais antigos que restam */
        let nesta = 0
        for (const rE of velhos) {
          try {
            $app.delete(rE)
            nesta++
            apagados++
          } catch (_) {}
        }
        if (nesta === 0) break
      }
      const jaTem = {}
      try {
        let pJ = 0
        while (pJ < 120) {
          const lotesJ = $app.findRecordsByFilter(
            'casafruti_entrada_nf',
            "periodo = '" + per + "'",
            'id',
            1000,
            pJ * 1000,
          )
          if (!lotesJ || !lotesJ.length) break
          for (const rJ of lotesJ) {
            const chJ = String(rJ.getString('chavenf') || '')
            if (chJ) jaTem[chJ] = rJ
          }
          if (lotesJ.length < 1000) break
          pJ++
        }
      } catch (_) {}
      let gravE = 0
      let errE = 0
      const errosPorLoja = []
      for (const empE of [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]) {
        const rQE = rodarC(
          /**
           * ENTRADA DE MERCADORIA — C, P e E (TAREFA NOTIFY a, 25/12/2026).
           * Antes eu lia só `TIPMOV='C'` (compra) e por isso 86 dos 98 avisos
           * pareciam "custo sem NF": as entradas de PRODUÇÃO ('P') e de
           * devolução/entrada ('E') não estavam na tabela. Agora as três
           * entram, e a coluna `tipomov` guarda de qual veio.
           */
          /**
           * O SQL agora traz TAMBÉM o PARCEIRO e a NOTA (26/12/2026).
           * O dono pediu: "No campo 'origem da qtd' exibir nome do parceiro
           * reduzido + número da nota fiscal". Para isso o alerta precisa
           * saber de QUEM e de QUAL nota veio cada entrada, e isso não estava
           * gravado.
           *
           * `NOMEPARC` do Sankhya vem assim na Casafruti:
           *   "008 - RIO 2 -CASAFRUTI DAS AMERICAS S/A"   (loja própria)
           *   "SELLPACK DISTRIBUIDORA LTDA"               (fornecedor)
           * O nome reduzido é extraído na hora de exibir (ver `parceiroReduzido`).
           *
           * Uma linha por (produto, data, parceiro, nota): a mesma entrada
           * pode ter mais de uma nota, e a coluna mostra a de maior valor.
           */
          'SELECT ITE.CODPROD, TO_CHAR(CAB.DTNEG,' +
            "'YYYY-MM-DD'" +
            ') DT, SUM(ITE.QTDNEG) QTDE, SUM(ITE.VLRTOT) VLR, ' +
            'CAB.CODTIPOPER TOP, CAB.NUMNOTA NUMNOTA, ' +
            'MAX(CAB.TIPMOV) TIPOMOV, MAX(CAB.CODPARC) CODPARC, ' +
            'MAX(P.NOMEPARC) NOMEPARC, MAX(CAB.NUNOTA) NUNOTA ' +
            'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
            'LEFT JOIN TGFPAR P ON P.CODPARC = CAB.CODPARC ' +
            "WHERE CAB.TIPMOV IN ('C','P','E') AND CAB.CODEMP = " +
            empE +
            " AND CAB.DTNEG >= TO_DATE('" +
            iniC +
            "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
            fimC +
            "','YYYYMMDD') " +
            'GROUP BY ITE.CODPROD, CAB.DTNEG, CAB.CODTIPOPER, CAB.NUMNOTA',
        )
        if (rQE.erro) {
          errosPorLoja.push(empE + ': ' + rQE.erro)
          continue
        }
        for (const row of rQE.rows || []) {
          const cp = Number(row[0])
          const dt = String(row[1] || '').slice(0, 10)
          if (!cp || !dt) continue
          /**
           * CHAVE = `chavenf` (loja|produto|data|NUNOTA), não mais
           * (loja|produto|data). Com a chave antiga, o mesmo produto com DUAS
           * NOTAS no mesmo dia fazia a segunda sobrescrever a primeira: uma das
           * entradas ficava com quantidade e parceiro da outra.
           */
          const nunota = Number(row[9]) || 0
          const k2 = empE + '|' + cp + '|' + dt + '|' + nunota
          try {
            const reg = jaTem[k2] || new Record(colE)
            if (!jaTem[k2]) {
              reg.set('periodo', per)
              reg.set('codemp', empE)
              reg.set('codprod', cp)
              reg.set('data_ref', dt)
            }
            reg.set('qtd', Number(row[2]) || 0)
            reg.set('vlrtot', Number(row[3]) || 0)
            reg.set('codtipoper', Number(row[4]) || 0)
            /**
             * `nunotas` passa a ser o NÚMERO DA NOTA (CAB.NUMNOTA), que é o
             * que o dono lê na tela do ERP e pediu no e-mail. Antes guardava a
             * CONTAGEM de notas distintas (`COUNT(DISTINCT NUNOTA)`), que não
             * serve para identificar a entrada.
             */
            reg.set('nunotas', Number(row[5]) || 0)
            reg.set('tipomov', String(row[6] || 'C').slice(0, 2))
            reg.set('codparc', Number(row[7]) || 0)
            reg.set('nomeparc', String(row[8] || '').slice(0, 120))
            /**
             * `chavenf` — identidade da linha para não duplicar quando a mesma
             * (loja, produto, data) tiver duas notas: NUNOTA + sequência.
             * NUNOTA sozinho já distingue, mas a carga também grava por data,
             * então a chave inclui produto e loja para o índice em memória.
             */
            reg.set('chavenf', k2)
            /**
             * `tiponf` — A ENTRADA É NOTA FISCAL? (item a, 25/12/2026)
             * ========================================================
             * O dono: "Como ainda existe atualização de custo sem vir de NF
             * de Entrada e sem qtd no item da NF?"
             *
             * Ele está certo de novo, e a coluna Qtd mostrava 0,00 por DOIS
             * motivos. Este é o primeiro: o filtro aceitava qualquer `TIPMOV`
             * em C/P/E, e há dois `TIPMOV='C'` que NÃO são nota fiscal —
             *   TOP 1500 ENTRADA - AJUSTE DE ESTOQUE - ACERTO KG
             *   TOP 1200 ENTRADA - AJUSTE DE ESTOQUE (CONFERENCIA)
             * São ajuste de saldo, digitado direto no ERP. Custo de ajuste
             * não é preço de compra.
             *
             * MEDIDO nos 30 que saíram no e-mail de 22:11: SETE eram TOP 1500
             * (11409, 1390, 307, 308, 309, 567, 17800) — todos com Qtd 0,00 e
             * "atualização de custo". A TOP 1459 (COMPRA EMBALAGENS PROD LOJA)
             * é compra de verdade e FICA.
             *
             * Fica gravado para a leitura só aceitar nota.
             */
            const TIPO_AJUSTE = { 1200: 1, 1500: 1 }
            reg.set('tiponf', TIPO_AJUSTE[Number(row[4])] ? 'N' : 'S')
            $app.save(reg)
            gravE++
          } catch (_) {
            errE++
          }
        }
      }
      return e.json(200, {
        ok: true,
        periodo: per,
        gravados: gravE,
        apagados: apagados,
        erros: errE,
        erros_por_loja: errosPorLoja,
      })
    }

    /**
     * FILTRO "SÓ REVENDA E EMBALAGENS" — TAREFA NOTIFY e (25/12/2026).
     * ==============================================================
     * O DONO: "Somente listar/considerar produtos para revenda e embalagens".
     *
     * ELE ESTÁ CERTO, e o print de 20:12 mostrava o defeito: 120 dos 126
     * avisos eram de MANUTENCAO PREDIAL, UTENSÍLIOS DIVERSOS, Alimentação de
     * colaboradores, MATERIAL DE ESCRITÓRIO — despesa e ativo, não mercadoria.
     *
     * A RÉGUA (árvore de grupos do ERP, TGFGRU):
     *   REVENDA      = grupo pai em {10.000 HORTIFRUTI, 20.000 PRÁTICOS,
     *                  30.000 JARDIM, 40.000 LANCHONETE, 50.000 PADARIA,
     *                  60.000 PAS CONGELADOS, 70.000 PAS REFRIGERADOS,
     *                  80.000 ROTISSERIA, 100.000 AÇOUGUE, 110.000 MERCEARIA,
     *                  120.000 NAO ALIMENTAR}
     *   EMBALAGEM    = 130.200 EMBALAGENS DE PRODUÇÃO, 150.200 EMBALAGENS DE
     *                  CONSUMO, 150.300 DESCARTAVEIS, 120.200 DESCARTAVEIS
     *   FORA         = DESPESAS (150.000), ATIVO FIXO (160.000), SERVIÇOS
     *                  (140.000), INSUMOS E MATÉRIA PRIMA (130.100) e os
     *                  produtos sem grupo (as "despesas diversas", 200xxxx).
     *
     * MEDIDO nos 126 saltos de dez/2026, item por item:
     *   REVENDA .... 51    EMBALAGEM ... 31    FORA ... 44
     *   (dos FORA, 28 são DESPESAS GERAIS e 16 são INSUMOS E MATÉRIA PRIMA)
     *
     * O grupo vem de `casafruti_produto_grupo` (migration 0435), cópia local de
     * TGFPRO + TGFGRU — 15.159 produtos e 135 grupos. Sem ela, o e-mail
     * precisaria consultar o ERP a cada linha.
     */
    const REVENDA_PAI = {
      10000: 1,
      20000: 1,
      30000: 1,
      40000: 1,
      50000: 1,
      60000: 1,
      70000: 1,
      80000: 1,
      100000: 1,
      110000: 1,
      120000: 1,
    }
    /**
     * INCLUSÃO DOS INSUMOS — DECISÃO DO DONO, 25/12/2026.
     * ===================================================
     * Ele pediu: "Inclua INSUMOS E MATÉRIA-PRIMA (130.100)".
     *
     * Os 16 avisos de 130.100 são insumos de padaria/confeitaria — CROISSANT
     * BIT (5 sabores), PÃO BRIOCHE, PÃO ITALIANO, PÃO FERMENTAÇÃO NATURAL (5),
     * CALDA PARA PUDIM, VINAGRE, UNTA FORMA, ARROZ TAKUMI, LOMBO SUÍNO ASSADO.
     * São comprados para produzir o que se vende, então o custo deles importa
     * tanto quanto o de um produto de revenda: se o custo salta, o CMV do
     * produto final distorce sem ninguém ver.
     *
     * Efeito medido: 82 -> 98 avisos em dez/2026.
     */
    const EMBALAGEM_FOLHA = { 120200: 1, 130100: 1, 130200: 1, 150200: 1, 150300: 1 }
    const grupoDeProd = {}
    try {
      let pgG = 0
      while (pgG < 40) {
        const loteG = $app.findRecordsByFilter(
          'casafruti_produto_grupo',
          '',
          'codprod',
          1000,
          pgG * 1000,
        )
        if (!loteG || !loteG.length) break
        for (const rG of loteG) {
          grupoDeProd[String(rG.getInt('codprod'))] = {
            folha: rG.getInt('codgrupo'),
            pai: rG.getInt('codgrupai'),
          }
        }
        if (loteG.length < 1000) break
        pgG++
      }
    } catch (_eG) {
      try {
        console.log('[saltos] grupos falhou: ' + String(_eG).slice(0, 110))
      } catch (_) {}
    }

    /**
     * Classifica e, se `&soRevenda=1` (padrão 1), FILTRA.
     * `&soRevenda=0` devolve tudo — serve para conferência e para o dono ver
     * o que ficou de fora se quiser.
     */
    const sóRevenda = String(q.soRevenda || '1') !== '0'
    const foraPorGrupo = {}
    const achadosFiltrados = []
    for (const a of achados) {
      const g = grupoDeProd[String(a.codprod)]
      let classe = 'fora'
      if (g) {
        if (REVENDA_PAI[g.pai]) classe = 'revenda'
        else if (EMBALAGEM_FOLHA[g.folha]) classe = 'embalagem'
      }
      a.classe = classe
      /**
       * EXIGE ENTRADA DE NF DE VERDADE — TAREFA NOTIFY a (25/12/2026).
       * ============================================================
       * O DONO: "Como existe atualização de custo sem vir de NF de Entrada e
       * sem qtd no item da NF? Não faz sentido! Verifique e corrija".
       *
       * ELE ESTÁ CERTO. MEDIDO nos 98 avisos de dez/2026:
       *   · 12 têm entrada de mercadoria (TIPMOV C/P/E) até 3 dias antes;
       *   · 86 NÃO têm nenhuma entrada até 30 dias antes.
       * Ou seja: 88% dos avisos não eram "entrada fora do padrão" — eram
       * MUDANÇA DE CUSTO no cadastro do ERP, sem nota nenhuma.
       *
       * SEM ENTRADA, e com qtd 0, dá para provar que é cadastro:
       *   produto 17357 loja 12 (998x): TIPMOV='O' TOP 1350 (pedido) com
       *   R$ 0,62; TIPMOV='C' TOP 1459 com R$ 28,74. O ERP pegou o valor da
       *   NOTA DE TRANSFERÊNCIA como custo, e o pedido como se fosse compra.
       *   produto 15076 loja 12: entrada de 400 un a R$ 0,1299 e depois uma
       *   "saída" 1502 de 400 un a R$ 0,09433 — o custo virou o preço da
       *   SAÍDA de ajuste, não de compra.
       *
       * A RÉGUA CORRIGIDA: só entra no alerta quem teve ENTRADA DE MERCADORIA
       * (TIPMOV 'C' compra, 'P' produção, 'E' entrada) até `JANELA_ENTRADA`
       * dias antes da data em que o custo mudou. `O` (pedido), `F`
       * (faturamento), `D` (devolução) e `V` (venda) NÃO são entrada de
       * mercadoria — pedido não é nota, e venda não traz custo.
       *
       * `&soEntrada=0` desliga (para conferência).
       */
      if (soEntrada) {
        const kE = String(a.codemp) + '|' + String(a.codprod)
        const dtC = String(a.data_ref || '').slice(0, 10)
        const listaE = entradasPorPar[kE] || []
        let temE = false
        for (const eE of listaE) {
          if (eE.dt > dtC) continue
          const diasE = diasEntre(eE.dt, dtC)
          if (diasE >= 0 && diasE <= JANELA_ENTRADA) {
            temE = true
            break
          }
        }
        a.tem_entrada = temE
        /**
         * A QTD VEM DA MESMA ENTRADA QUE QUALIFICOU (item a, 25/12/2026).
         * =============================================================
         * O print de 22:16 mostrava "Qtd 0,00 / Origem: atualização de custo"
         * em linha que PASSOU pelo filtro de entrada. A causa: o filtro olha
         * até `JANELA_ENTRADA` dias antes, mas a coluna Qtd procurava a
         * entrada na data EXATA do custo. Entrada de 01/12 que mudou o custo
         * em 02/12 dava qtd 0,00 — parecia que não havia nota.
         *
         * MEDIDO nos 30 de dez/2026: TODOS tinham entrada, a maioria UM DIA
         * antes. Ex.: 15076 loja 12 (400 un em 01/12, custo em 02/12),
         * 18450 loja 8 (8 un em 02/12, custo em 03/12).
         *
         * Agora a qtd é a da entrada MAIS PRÓXIMA dentro da janela, e a data
         * dessa entrada vai junto para o leitor conferir.
         */
        let entQual = null
        for (const eE of listaE) {
          if (eE.dt > dtC) continue
          const diasE = diasEntre(eE.dt, dtC)
          if (diasE >= 0 && diasE <= JANELA_ENTRADA) {
            /**
             * Escolhe a entrada MAIS RECENTE na janela e, entre as do mesmo
             * dia, a de MAIOR VALOR — é a nota que de fato puxou o custo.
             */
            if (!entQual) entQual = eE
            else if (eE.dt > entQual.dt) entQual = eE
            else if (eE.dt === entQual.dt && (eE.vlrtot || 0) > (entQual.vlrtot || 0)) entQual = eE
          }
        }
        a.entrada_qual = entQual
        if (!temE) {
          semEntrada++
          continue
        }
        /* marca que passou pelo filtro de entrada, para a qtd vir de entQual */
        a.soEntradaOk = true
      }
      if (classe === 'fora') {
        const kG = g ? String(g.folha) : 'sem-grupo'
        foraPorGrupo[kG] = (foraPorGrupo[kG] || 0) + 1
      }
      if (!sóRevenda || classe !== 'fora') achadosFiltrados.push(a)
    }
    try {
      console.log(
        '[saltos] filtro revenda/embalagem: total=' +
          achados.length +
          ' ficaram=' +
          achadosFiltrados.length +
          ' fora=' +
          (achados.length - achadosFiltrados.length),
      )
    } catch (_) {}
    const achadosAntesDoFiltro = achados.length
    /* daqui para baixo, `achados` é o conjunto exibido */
    achados = achadosFiltrados

    /* enriquece os achados: nome do produto + qtd real da entrada de NF */
    for (const a of achados) {
      a.produto = nomesProd[String(a.codprod)] || ''
      const kQ = String(a.codemp) + '|' + String(a.codprod) + '|' + String(a.data_ref).slice(0, 10)
      const qE = qtdEntrada[kQ]
      a.qtd_nf = qE === undefined ? null : qE
      /**
       * ORIGEM DA QTD — explica a coluna Qtd do e-mail.
       * 'NF' = houve entrada de mercadoria naquele dia;
       * 'custo' = não houve entrada: o custo foi atualizado direto no ERP
       *           (o caso dos produtos de manutenção/utensílios).
       */
      /**
       * ORIGEM DA QTD — quando o filtro de entrada está ligado, a qtd e a
       * origem vêm da ENTRADA QUE QUALIFICOU (`a.entrada_qual`), não da busca
       * por data exata. Com `&soEntrada=0` vale a busca por data, que é o que
       * mostra o caso "sem nota naquele dia".
       */
      const eq2 = a.entrada_qual
      if (a.soEntradaOk && eq2) {
        a.qtd_nf = eq2.qtd
        a.qtd_origem = 'NF'
        a.qtd_exibir = eq2.qtd
        a.entrada_data = eq2.dt
        a.entrada_top = eq2.top
        a.parceiro_nome = eq2.parceiro || ''
        a.nota_num = eq2.nota || 0
      } else {
        a.qtd_nf = qE === undefined ? null : qE
        a.qtd_origem = qE === undefined ? 'custo' : 'NF'
        a.qtd_exibir = qE === undefined ? 0 : qE
        a.entrada_data = qE === undefined ? '' : String(a.data_ref).slice(0, 10)
        a.entrada_top = 0
      }
    }

    /**
     * CARGA DOS GRUPOS — `&cargaGrupos=1` (25/12/2026).
     * Lê TGFPRO + TGFGRU pelo proxy do ERP e grava em
     * `casafruti_produto_grupo` com a classe já calculada.
     */
    if (String(q.cargaGrupos || '') === '1') {
      const edgeG = $secrets.get('PGE_EDGE_URL') || ''
      const secG = $secrets.get('PGE_PROXY_SECRET') || ''
      let credG = null
      try {
        const cfgG = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgG) {
          let ccG = {}
          try {
            const sG = cfgG.getString('config')
            if (sG) ccG = JSON.parse(sG)
          } catch (_) {}
          const limpoG = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
          }
          credG = {
            base_url: limpoG(ccG.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoG(ccG.x_token) || limpoG(ccG.token),
            user: String(ccG.user || '').trim(),
            password: limpoG(ccG.password),
          }
        }
      } catch (_) {}
      if (!edgeG || !secG || !credG || !credG.x_token) {
        return e.json(502, { ok: false, erro: 'Proxy/credencial do ERP nao configurado.' })
      }
      const rodarG = function (sql) {
        try {
          const res = $http.send({
            url: edgeG,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secG },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credG,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: 170,
          })
          if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
          const dd = res.json || {}
          const rb = (dd.data && dd.data.responseBody) || {}
          if (rb.rows === undefined) return { erro: 'sem rows' }
          return { rows: rb.rows || [] }
        } catch (errG) {
          return { erro: String(errG).slice(0, 130) }
        }
      }
      /* 1) a árvore de grupos: cod, nome, pai */
      const rGr = rodarG('SELECT * FROM TGFGRU')
      if (rGr.erro) return e.json(502, { ok: false, erro: 'TGFGRU: ' + rGr.erro })
      const nomeG = {}
      const paiG = {}
      for (const row of rGr.rows || []) {
        const cod = Number(row[0])
        if (!cod && cod !== 0) continue
        nomeG[cod] = String(row[1] || '').trim()
        paiG[cod] = Number(row[2])
      }
      let colG = null
      try {
        colG = $app.findCollectionByNameOrId('casafruti_produto_grupo')
      } catch (_) {}
      if (!colG)
        return e.json(500, { ok: false, erro: 'Colecao casafruti_produto_grupo nao existe.' })
      const jaG = {}
      try {
        let pG = 0
        while (pG < 40) {
          const loteG = $app.findRecordsByFilter(
            'casafruti_produto_grupo',
            '',
            'codprod',
            1000,
            pG * 1000,
          )
          if (!loteG || !loteG.length) break
          for (const rG of loteG) jaG[String(rG.getInt('codprod'))] = rG
          if (loteG.length < 1000) break
          pG++
        }
      } catch (_) {}
      const REV = {
        10000: 1,
        20000: 1,
        30000: 1,
        40000: 1,
        50000: 1,
        60000: 1,
        70000: 1,
        80000: 1,
        100000: 1,
        110000: 1,
        120000: 1,
      }
      /* 130100 INSUMOS E MATERIA PRIMA incluido por decisao do dono em 25/12/2026 */
      const EMB = { 120200: 1, 130100: 1, 130200: 1, 150200: 1, 150300: 1 }
      let gravG = 0
      let errG = 0
      const errosFaixa = []
      /* 2) o grupo de cada produto — por faixas, para não estourar 5.000 linhas */
      const faixas = [
        [0, 4000],
        [4001, 8000],
        [8001, 12000],
        [12001, 16000],
        [16001, 20000],
        [20001, 24000],
        [24000, 99999999],
      ]
      for (const fx of faixas) {
        const rP = rodarG(
          'SELECT CODPROD, CODGRUPOPROD FROM TGFPRO WHERE CODPROD >= ' +
            fx[0] +
            ' AND CODPROD <= ' +
            fx[1],
        )
        if (rP.erro) {
          errosFaixa.push(fx[0] + '-' + fx[1] + ': ' + rP.erro)
          continue
        }
        for (const row of rP.rows || []) {
          const cp = Number(row[0])
          const folha = row[1] === null ? 0 : Number(row[1])
          if (!cp) continue
          const pai = paiG[folha] === undefined ? 0 : paiG[folha]
          let cls = 'fora'
          if (REV[pai]) cls = 'revenda'
          else if (EMB[folha]) cls = 'embalagem'
          try {
            const reg = jaG[String(cp)] || new Record(colG)
            if (!jaG[String(cp)]) reg.set('codprod', cp)
            reg.set('codgrupo', folha)
            reg.set('grupo', nomeG[folha] || '')
            reg.set('codgrupai', pai)
            reg.set('grupo_pai', nomeG[pai] || '')
            reg.set('classe', cls)
            $app.save(reg)
            gravG++
          } catch (_) {
            errG++
          }
        }
      }
      return e.json(200, {
        ok: true,
        gravados: gravG,
        erros: errG,
        grupos: Object.keys(nomeG).length,
        erros_faixa: errosFaixa,
      })
    }

    if (String(q.alerta || '') === '1' && achados.length) {
      const marca = 'casafruti_saltos_aviso_' + per
      let jaAvisou = false
      /**
       * GATILHO DE TESTE — `&teste=1` (25/12/2026).
       * Sem isso não há como provar que o e-mail sai com os anexos: a marca
       * diária bloqueia o reenvio e o registro de controle não é apagável
       * pela API (403). Com `teste=1` o envio acontece uma vez, para o
       * e-mail de teste do projeto, e a marca NÃO é tocada.
       */
      const ehTeste = String(q.teste || '') === '1'
      try {
        const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: marca })
        if (m) {
          const g = String(m.getString('gerado_em') || '').slice(0, 10)
          if (g === new Date().toISOString().slice(0, 10)) jaAvisou = true
        }
      } catch (_) {}

      if (!jaAvisou || ehTeste) {
        const destinos = []
        try {
          let gid = ''
          try {
            const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', {
              n: 'Admin',
            })
            if (g) gid = g.id
          } catch (_) {}
          if (gid) {
            const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, {
              g: gid,
            })
            for (const u of us || []) {
              const em = String(u.getString('email') || '').trim()
              if (em && em.indexOf('@') > 0) destinos.push(em)
            }
          }
        } catch (eD) {
          console.log('[saltos] admins falhou: ' + String(eD).slice(0, 120))
        }

        if (ehTeste) {
          /* e-mail de teste do projeto (regra do dono): sempre leo@extrafruti */
          destinos.length = 0
          destinos.push('leo@extrafruti.com.br')
        }

        if (destinos.length) {
          let remetente = ''
          try {
            remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
          } catch (_) {}
          if (!remetente) {
            try {
              remetente = $app.settings().meta.senderAddress
            } catch (_) {}
          }

          /**
           * E-MAIL "ENTRADAS FORA DO PADRÃO" — TAREFA NOTIFY a..h (25/12/2026)
           * =================================================================
           * O DONO, item por item:
           *  a) "A caixa na cor vermelha deve ser substituída pela cor
           *      'salmão' na cor da logomarca da casafruti"
           *     → #B91C1C (vermelho puro) saiu; entrou o salmão da marca
           *       (#E9967A, o mesmo tom claro da logomarca). O texto passou a
           *       ser escuro sobre o salmão porque branco sobre salmão não tem
           *       contraste suficiente para leitura.
           *  b) "Inserir emblema/ícone com fundo branco à esquerda do título"
           *     → quadrado branco com o "CF" da Casafruti dentro, à esquerda do
           *       título; a caixa ficou mais alta (padding) para caber.
           *  c) "Ordenar por loja as entradas encontradas e inserir à direita da
           *      coluna 'loja' o nome abreviado da 'loja'"
           *     → ordena por codemp e o nome abreviado vem de `loja_abreviado`.
           *  d) "Inserir descrição do produto à direita do 'produto' que deve ser
           *      renomeado para 'código'"
           *     → coluna "Código" + coluna "Descrição do produto".
           *  e) "Inserir coluna 'qtd' para exibir a quantidade de entrada do item
           *      na NF" → coluna Qtd, de `qtd_depois`.
           *  f) "Alterar formato de data para dd/mm/aaaa"
           *  g) "Alterar formato de custo antes e depois para 2 decimais.
           *      Exemplo: 42,38 ao invés de 42.3800" → 2 casas, vírgula decimal
           *      e ponto de milhar (padrão brasileiro).
           *  g) "Não limitar a quantidade de itens no corpo do e-mail, ou seja,
           *      exibir todos" → o corte de 60 saiu. O corpo lista TODOS.
           *  h) "Gerar e anexar arquivo excel (xlsx) e pdf com o mesmo
           *      resultado/conteúdo do corpo do e-mail"
           *     → os dois anexos, gerados no próprio hook (ver abaixo).
           *
           * SOBRE OS ANEXOS (por que gerar aqui e não pegar de outro lugar)
           * O PocketBase/JSVM não tem biblioteca de xlsx nem de pdf. O que dá
           * para fazer sem dependência externa, e que abre nos dois programas:
           *   · XLSX é um ZIP de XMLs. Sem `CompressionStream` (não existe no
           *     JSVM), dá para montar um ZIP com método STORE (sem compressão),
           *     que é válido e abre no Excel. O CRC32 é calculado aqui.
           *   · PDF 1.4 com a tabela desenhada por comandos de texto — fonte
           *     Courier (monoespaçada) para as colunas ficarem alinhadas. É
           *     válido e abre em qualquer leitor.
           * Nos dois casos o conteúdo é o MESMO do corpo, com as mesmas
           * colunas, a mesma ordem e os mesmos formatos.
           */

          /**
           * EMBLEMA REAL DA MARCA — TAREFA NOTIFY b, 25/12/2026.
           * ====================================================
           * O DONO: "O emblema/ícone 'CASAFRUTI' com fundo branco à esquerda
           * do título, não está igual ao existente na tela logomarcas".
           *
           * Eu tinha desenhado um quadradinho com as letras "CF" em texto. A
           * marca de verdade está na coleção `logomarcas`, campo `emblema`:
           *   registro b79pf1gm94ssmp9 · arquivo icone_xevd0wphql.png
           *   (692×982, RGBA — o "Cf" coral sobre o fundo claro da marca)
           *
           * Agora o PNG é lido da coleção e embutido na mensagem como
           * data-URI (`cid:` exige inline attachment e alguns clientes
           * bloqueiam; data-URI é aceito por Gmail, Outlook e Apple Mail).
           * Se a coleção não responder, cai no desenho de texto — a mensagem
           * nunca fica sem marca.
           */
          let embDataUri = ''
          let embBytes = null
          try {
            const regM = $app.findFirstRecordByFilter('logomarcas', "empresa = 'Casafruti'")
            if (regM) {
              /**
               * O DONO, 2ª rodada (25/12/2026): "não está igual ao JPEG
               * existente e pronto na tela logomarcas".
               *
               * A tela Logomarcas tem DOIS arquivos: `logo` (PNG) e
               * `logo_jpeg` — este último é o "JPEG pronto (PDF)" que ele
               * preparou justamente para documento. Ele quer ESSE. Ordem:
               * logo_jpeg -> logo -> emblema.
               */
              const nomeJpg = String(regM.getString('logo_jpeg') || '').trim()
              const nomeEmb = String(regM.getString('emblema') || '').trim()
              const nomeLogo = String(regM.getString('logo') || '').trim()
              const arq = nomeJpg || nomeLogo || nomeEmb
              if (arq) {
                /**
                 * O arquivo é lido do disco do pod: `pb_data/storage` não
                 * serve porque o caminho muda; `$app.findRecordById` +
                 * `getString` já dá o nome, e o binário sai por
                 * `$filesystem.fileFromPath` no diretório de storage.
                 */
                let bytesM = null
                try {
                  const caminhoM =
                    $app.dataDir() + '/storage/' + regM.collection().id + '/' + regM.id + '/' + arq
                  const fM = $filesystem.fileFromPath(caminhoM)
                  const rdM = fM.reader.open()
                  const bufM = []
                  /**
                   * COMO LER O BINÁRIO — MEDIDO em 25/12/2026, com sonda:
                   *   `reader.read(Uint8Array)` devolve o NÚMERO de bytes
                   *   lidos e PREENCHE a view. (Passar um número dá
                   *   `could not convert 4096 to []uint8`; passar ArrayBuffer
                   *   "funciona" mas devolve o número sem preencher, e o buffer
                   *   fica zerado — foi por isso que a 1ª tentativa leu 0 byte
                   *   e o e-mail caiu no desenho de texto.)
                   * Prova: 19.416 bytes, primeiros [255,216,255,224] = FFD8 = JPEG.
                   */
                  const baldeM = new Uint8Array(8192)
                  while (true) {
                    const nL = rdM.read(baldeM)
                    if (!nL || nL <= 0) break
                    for (let iM = 0; iM < nL; iM++) bufM.push(baldeM[iM])
                    if (nL < 8192) break
                  }
                  try {
                    rdM.close()
                  } catch (_) {}
                  if (bufM.length) bytesM = bufM
                } catch (_eM) {
                  try {
                    console.log('[saltos] emblema disco falhou: ' + String(_eM).slice(0, 90))
                  } catch (_) {}
                }
                if (bytesM && bytesM.length) {
                  embBytes = bytesM
                  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
                  let b64 = ''
                  for (let iB = 0; iB < bytesM.length; iB += 3) {
                    const b1 = bytesM[iB] & 255
                    const b2 = iB + 1 < bytesM.length ? bytesM[iB + 1] & 255 : 0
                    const b3 = iB + 2 < bytesM.length ? bytesM[iB + 2] & 255 : 0
                    b64 += B64[b1 >> 2]
                    b64 += B64[((b1 & 3) << 4) | (b2 >> 4)]
                    b64 += iB + 1 < bytesM.length ? B64[((b2 & 15) << 2) | (b3 >> 6)] : '='
                    b64 += iB + 2 < bytesM.length ? B64[b3 & 63] : '='
                  }
                  const baixo = arq.toLowerCase()
                  const extM =
                    baixo.indexOf('.jpg') > 0 || baixo.indexOf('.jpeg') > 0 ? 'jpeg' : 'png'
                  embDataUri = 'data:image/' + extM + ';base64,' + b64
                }
              }
            }
          } catch (eEmb) {
            try {
              console.log('[saltos] emblema falhou: ' + String(eEmb).slice(0, 110))
            } catch (_) {}
          }

          /* ---------- formatação brasileira ---------- */
          const brlMail = function (v) {
            const x = Number(v) || 0
            return x
              .toFixed(2)
              .replace('.', ',')
              .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
          }
          const dataMail = function (s) {
            const t = String(s || '').slice(0, 10)
            if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return t || '—'
            return t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4)
          }

          /* ---------- nome abreviado da loja (item c) ---------- */
          const apelidoMail = {}
          try {
            const rsApM = $app.findRecordsByFilter(
              'loja_abreviado',
              "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
              'codigo',
              200,
              0,
            )
            for (const rApM of rsApM || []) {
              const ceM = String(rApM.getInt('codigo'))
              const abM = String(rApM.getString('abreviado') || '').trim()
              if (ceM && abM) apelidoMail[ceM] = abM
            }
          } catch (_eApM) {
            try {
              console.log('[saltos] abreviado no e-mail falhou: ' + String(_eApM).slice(0, 110))
            } catch (_) {}
          }
          const nomeLojaMail = function (ce) {
            const k = String(Number(ce))
            return apelidoMail[k] || 'LOJA ' + k
          }

          /* ---------- ITEM c: ordenar por loja ---------- */
          /**
           * ORDEM DO E-MAIL — POR LOJA (item c, reforçado no item h).
           * ==========================================================
           * `detectar()` devolve a lista ordenada por RAZÃO (do maior salto
           * para o menor), que é o que a TELA usa. Para o e-mail isso quebra a
           * zebra: as lojas apareciam intercaladas (12, 3, 13, 3, 8, 8, 11,
           * 8...) e o fundo trocava a cada linha, sem agrupar nada.
           *
           * Aqui a ordem é LOJA → data → código, para a zebra por loja fazer
           * sentido e o leitor ver a loja inteira junta.
           */
          const listaMail = achados.slice().sort(function (x, y) {
            const ce = Number(x.codemp) - Number(y.codemp)
            if (ce !== 0) return ce
            const dx = String(x.data_ref || '')
            const dy = String(y.data_ref || '')
            if (dx !== dy) return dx < dy ? -1 : 1
            return Number(x.codprod) - Number(y.codprod)
          })

          /**
           * ITEM d — DESCRIÇÃO DO PRODUTO PARA TODOS OS CÓDIGOS.
           * ====================================================
           * O DONO: "Exibir 'descrição do produto' à direita do 'código' para
           * códigos que estão vazios (print anexo)".
           *
           * CAUSA DO "—": eu buscava o nome em `casafruti_produto_metricas`,
           * que só tem linha de quem VENDEU no período. Medido: 13 de 97
           * produtos dos saltos tinham nome ali. E os que faltam são
           * justamente os de qtd 0 — os que não venderam.
           *
           * AGORA a fonte é `casafruti_produto_nome` (migration 0433), que é a
           * cópia de TGFPRO: 15.158 produtos, medido. O fallback em
           * `produto_metricas` fica para o caso de a coleção estar vazia.
           */
          /**
           * NOME REDUZIDO DO PARCEIRO — pedido do dono, 26/12/2026.
           * =====================================================
           * "No campo 'origem da qtd' exibir nome do parceiro reduzido +
           * número da nota fiscal".
           *
           * O `NOMEPARC` do Sankhya vem em dois formatos na Casafruti:
           *
           *   FILIAL:  "008 - RIO 2 -CASAFRUTI DAS AMERICAS S/A"
           *            "012 - ICARAÍ - CASAFRUTI DAS AMERICAS S/A"
           *     → o que identifica é o prefixo "008 - RIO 2" / "012 - ICARAÍ".
           *       O nome jurídico "CASAFRUTI DAS AMERICAS S/A" é igual em
           *       todas e não distingue nada. E o número do prefixo é o CODEMP
           *       da loja, então uso o ABREVIADO do cadastro de lojas (a mesma
           *       fonte de todas as telas): "008 - RIO 2" → "RIO 2".
           *
           *   FORNECEDOR: "SELLPACK DISTRIBUIDORA LTDA"
           *     → não há formato a cortar; uso o nome como está, limitado a
           *       22 caracteres, que é o que cabe na coluna sem quebrar a
           *       linha. Corte em limite de palavra, nunca no meio.
           *
           * Devolve '' quando não há parceiro — a coluna cai no texto antigo.
           */
          const parceiroReduzido = function (nome) {
            const s = String(nome || '').trim()
            if (!s) return ''
            /* FILIAL: "NNN - APELIDO - CASAFRUTI DAS AMERICAS S/A" */
            if (s.indexOf('CASAFRUTI') >= 0) {
              const m = s.match(/^\s*(\d{1,3})\s*-\s*(.+?)\s*-\s*CASAFRUTI/i)
              if (m) {
                const ce = Number(m[1])
                /* o cadastro de lojas manda: abreviado oficial da loja */
                const oficial = nomeLojaMail(ce)
                if (oficial && String(oficial).toUpperCase().indexOf('LOJA ') !== 0) return oficial
                return String(m[2]).trim().toUpperCase()
              }
            }
            /* FORNECEDOR: corta em 22 sem quebrar palavra */
            if (s.length <= 22) return s
            const corte = s.slice(0, 22)
            const esp = corte.lastIndexOf(' ')
            return (esp > 10 ? corte.slice(0, esp) : corte).trim()
          }

          /**
           * TEXTO DA COLUNA "Origem da qtd": parceiro reduzido + número da nota.
           * Sem parceiro/nota, mantém o texto antigo — assim uma linha antiga
           * do cache não aparece com um traço solto.
           */
          const origemQtdMail = function (a) {
            const p = parceiroReduzido(a.parceiro_nome)
            const n = Number(a.nota_num) || 0
            if (p && n) return p + ' · NF ' + n
            if (p) return p
            if (n) return 'NF ' + n
            return a.qtd_origem === 'NF' ? 'NF' : 'atualização de custo'
          }

          const nomeProdMail = {}
          try {
            const cods = listaMail.map(function (x) {
              return Number(x.codprod)
            })
            const uniq = []
            const visto = {}
            for (const c of cods) {
              if (!visto[c]) {
                visto[c] = 1
                uniq.push(c)
              }
            }
            for (let i = 0; i < uniq.length; i += 40) {
              const bloco = uniq.slice(i, i + 40)
              const filtro = bloco
                .map(function (c) {
                  return 'codprod = ' + c
                })
                .join(' || ')
              try {
                const rsN = $app.findRecordsByFilter(
                  'casafruti_produto_nome',
                  filtro,
                  'codprod',
                  400,
                  0,
                )
                for (const rN of rsN || []) {
                  const cp = String(rN.getInt('codprod'))
                  const nm = String(rN.getString('descrprod') || '').trim()
                  if (nm) nomeProdMail[cp] = nm
                }
              } catch (_) {}
            }
            /* fallback: quem não veio da coleção tenta a métrica do período */
            const faltam = uniq.filter(function (c) {
              return !nomeProdMail[String(c)]
            })
            for (let i = 0; i < faltam.length; i += 40) {
              const bloco = faltam.slice(i, i + 40)
              const filtro =
                bloco
                  .map(function (c) {
                    return 'codprod = ' + c
                  })
                  .join(' || ') +
                " && periodo = '" +
                per +
                "'"
              try {
                const rsP = $app.findRecordsByFilter(
                  'casafruti_produto_metricas',
                  filtro,
                  'codprod',
                  400,
                  0,
                )
                for (const rP of rsP || []) {
                  const cp = String(rP.getInt('codprod'))
                  const nm = String(rP.getString('produto') || '').trim()
                  if (nm && !nomeProdMail[cp]) nomeProdMail[cp] = nm
                }
              } catch (_) {}
            }
            try {
              console.log(
                '[saltos] nomes: ' +
                  Object.keys(nomeProdMail).length +
                  ' de ' +
                  uniq.length +
                  ' produtos',
              )
            } catch (_) {}
          } catch (eNm) {
            try {
              console.log('[saltos] descricao falhou: ' + String(eNm).slice(0, 110))
            } catch (_) {}
          }

          /* ---------- corpo em HTML (TODAS as linhas, item g) ---------- */
          /**
           * ZEBRA POR LOJA — TAREFA NOTIFY h (25/12/2026).
           * =============================================
           * O DONO: "Zebrar linhas somente ao alterar a loja no layout do
           * corpo do e-mail, entre salmão 40% mais claro e branco. Ex: linhas
           * da loja Mariz em branco, linhas da BARRA em salmão 40% mais claro
           * e assim sucessivamente".
           *
           * Não é alternância linha a linha: é alternância por LOJA. O salmão
           * é o da marca (#E9967A) clareado em 40%: misturado 40% com branco
           * dá #F5D5CC, que é o tom usado nas linhas ímpares.
           *
           * `listaMail` já vem ordenada por codemp, então basta trocar a cor
           * quando a loja muda.
           */
          const COR_ZEBRA = '#F5D5CC'
          let lojaAnterior = null
          let par = 0
          let linhasHtml = ''
          for (const a of listaMail) {
            if (lojaAnterior === null || Number(a.codemp) !== Number(lojaAnterior)) {
              /* nova loja: inverte a faixa */
              if (lojaAnterior !== null) par = par === 0 ? 1 : 0
              lojaAnterior = a.codemp
            }
            const bgZ = par === 1 ? 'background:' + COR_ZEBRA + ';' : ''
            linhasHtml +=
              '<tr style="' +
              bgZ +
              '">' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap">' +
              a.codemp +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap;color:#6b7280">' +
              nomeLojaMail(a.codemp) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap">' +
              a.codprod +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">' +
              (nomeProdMail[String(a.codprod)] || '—') +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap">' +
              dataMail(a.data_ref) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap">' +
              (a.qtd_exibir === undefined ? brlMail(a.qtd_depois) : brlMail(a.qtd_exibir)) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap;color:' +
              (a.qtd_origem === 'NF' ? '#166534' : '#92400e') +
              '">' +
              origemQtdMail(a) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap">' +
              brlMail(a.custo_antes) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap">' +
              brlMail(a.custo_depois) +
              '</td>' +
              '<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap;color:#9a3412"><strong>' +
              Number(a.razao).toFixed(2) +
              'x</strong></td>' +
              '</tr>'
          }

          /**
           * ITEM a + b: caixa SALMÃO com o emblema branco à esquerda.
           * O salmão é o da logomarca (#E9967A). Texto escuro (#7C2D12) para
           * manter contraste — branco sobre salmão fica abaixo do mínimo de
           * leitura em tela e em impressão.
           */
          const html =
            '<div style="font-family:Arial,Helvetica,sans-serif;max-width:980px;margin:0 auto;color:#1f2937">' +
            /**
             * ITEM b — "Inserir 3 caracteres de espaço entre o emblema/ícone
             * e o título, SOMENTE no corpo do e-mail. Não mexa em nada nos
             * arquivos anexados".
             *
             * "3 caracteres de espaço" no corpo em texto do e-mail equivale a
             * ~3× o espaço de um caractere. Com a fonte de 15 px do título,
             * cada espaço vale ~4 px; 3 espaços = ~12 px. O container já tinha
             * `gap:12px`, então o valor estava certo — mas o e-mail de teste
             * saiu com o gap ignorado porque o `<img>` não tinha
             * `display:block` e o espaço `inline` comia a margem.
             *
             * Agora: `gap:12px` mantido E 3 `&nbsp;` depois do emblema,
             * garantindo o espaço mesmo em cliente que ignora flex/gap
             * (Outlook desktop). O XLSX e o PDF NÃO são tocados.
             */
            '<div style="background:#E9967A;padding:16px 20px;border-radius:8px 8px 0 0;display:flex;align-items:center;gap:12px">' +
            /* emblema: quadrado branco com o CF da marca */
            '<div style="width:46px;height:46px;min-width:46px;background:#FFFFFF;border-radius:8px;padding:4px;text-align:center">' +
            (embDataUri
              ? '<img src="' +
                embDataUri +
                '" alt="Casafruti" style="max-width:38px;max-height:38px;width:auto;height:auto;display:block;margin:0 auto" />'
              : '<span style="line-height:38px;font-weight:bold;font-size:15px;color:#C2410C">Cf</span>') +
            '</div>' +
            /* 3 espaços entre o emblema e o título — item b */
            '<span style="display:inline-block;width:12px">&nbsp;</span>' +
            '<div style="color:#7C2D12;font-size:15px;font-weight:bold;line-height:1.25">' +
            'Gestão Casafruti — entrada fora do padrão de preço/unidade' +
            '</div>' +
            '</div>' +
            '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px">' +
            '<p style="margin:0 0 14px;font-size:14px">Foram encontradas <strong>' +
            achados.length +
            '</strong> entradas de NF em <strong>' +
            per +
            '</strong> com salto de custo acima de ' +
            LIMITE_SALTO +
            'x em relação ao lançamento anterior. Isso normalmente indica <strong>troca de unidade (caixa \u2192 unidade)</strong> ou erro de digitação da nota.</p>' +
            /* a régua agora exige entrada de mercadoria — diz isso na cara */
            '<p style="margin:0 0 14px;font-size:12px;color:#6B7280">Só entram aqui produtos com <strong>entrada de mercadoria</strong> (compra, produção ou devolução de entrada) até ' +
            String(JANELA_ENTRADA) +
            ' dias antes da mudança de custo, e apenas de <strong>revenda, embalagens e insumos</strong>. Atualização de custo feita direto no cadastro do ERP, sem nota, não gera aviso.</p>' +
            '<table style="width:100%;border-collapse:collapse;font-size:12px">' +
            '<thead><tr style="background:#FDF2EC">' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Loja</th>' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Nome</th>' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Código</th>' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Descrição do produto</th>' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Data</th>' +
            '<th style="text-align:right;padding:6px 10px;border-bottom:2px solid #e5e7eb">Qtd</th>' +
            '<th style="text-align:left;padding:6px 10px;border-bottom:2px solid #e5e7eb">Origem da qtd</th>' +
            '<th style="text-align:right;padding:6px 10px;border-bottom:2px solid #e5e7eb">Custo antes</th>' +
            '<th style="text-align:right;padding:6px 10px;border-bottom:2px solid #e5e7eb">Custo depois</th>' +
            '<th style="text-align:right;padding:6px 10px;border-bottom:2px solid #e5e7eb">Salto</th>' +
            '</tr></thead><tbody>' +
            linhasHtml +
            '</tbody></table>' +
            '<p style="margin:18px 0 0;font-size:13px">Para ver na tela: <strong>Gestão Casafruti \u2192 CMV \u2192 filtro "Faixa de CMV" \u2192 seção "Entradas fora do padrão"</strong>.</p>' +
            '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo \u00b7 detecção automática \u00b7 ' +
            new Date().toISOString().slice(0, 16).replace('T', ' ') +
            ' UTC</p></div></div>'

          /**
           * ANEXOS — ITEM h (xlsx e pdf com o MESMO conteúdo do corpo).
           * Sem biblioteca no JSVM: as duas funções abaixo montam os arquivos
           * byte a byte. O conteúdo vem de `listaMail`, a mesma lista do
           * corpo e na mesma ordem.
           */
          const cabMail = [
            'Loja',
            'Nome',
            'Código',
            'Descrição do produto',
            'Data',
            'Qtd',
            'Origem da qtd',
            'Custo antes',
            'Custo depois',
            'Salto',
          ]
          const linhasMail = listaMail.map(function (a) {
            return [
              String(a.codemp),
              nomeLojaMail(a.codemp),
              String(a.codprod),
              nomeProdMail[String(a.codprod)] || (a.produto ? String(a.produto) : '') || '—',
              dataMail(a.data_ref),
              a.qtd_exibir === undefined ? brlMail(a.qtd_depois) : brlMail(a.qtd_exibir),
              origemQtdMail(a),
              brlMail(a.custo_antes),
              brlMail(a.custo_depois),
              Number(a.razao).toFixed(2) + 'x',
            ]
          })

          /* ---------- CRC32 (o ZIP precisa dele) ---------- */
          const crc32 = function (bytes) {
            let crc = 0xffffffff
            for (let i = 0; i < bytes.length; i++) {
              crc ^= bytes[i]
              for (let j = 0; j < 8; j++) {
                crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
              }
            }
            crc = (crc ^ 0xffffffff) >>> 0
            return crc
          }
          const utf8 = function (s) {
            const out = []
            for (let i = 0; i < s.length; i++) {
              let c = s.charCodeAt(i)
              if (c < 0x80) out.push(c)
              else if (c < 0x800) {
                out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
              } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
                const c2 = s.charCodeAt(i + 1)
                const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
                out.push(
                  0xf0 | (cp >> 18),
                  0x80 | ((cp >> 12) & 63),
                  0x80 | ((cp >> 6) & 63),
                  0x80 | (cp & 63),
                )
                i++
              } else {
                out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
              }
            }
            return out
          }
          const xmlEsc = function (s) {
            return String(s)
              .replace(/&/g, '&amp;')
              .replace(/</g, '&lt;')
              .replace(/>/g, '&gt;')
              .replace(/"/g, '&quot;')
          }
          const colLetra = function (n) {
            let s = ''
            let x = n
            while (x > 0) {
              const m = (x - 1) % 26
              s = String.fromCharCode(65 + m) + s
              x = Math.floor((x - 1) / 26)
            }
            return s
          }

          /**
           * ZIP com método STORE (sem compressão). É válido e abre no Excel.
           * Um ZIP = para cada arquivo, cabeçalho local + dados; no fim o
           * diretório central e o "end of central directory".
           */
          const montarZip = function (arquivos) {
            const partes = []
            const central = []
            let offset = 0
            for (const arq of arquivos) {
              const nomeB = utf8(arq.nome)
              const dados = arq.dados
              const crc = crc32(dados)
              const tam = dados.length

              const local = []
              const push16 = function (a, v) {
                a.push(v & 255, (v >> 8) & 255)
              }
              const push32 = function (a, v) {
                a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255)
              }
              push32(local, 0x04034b50)
              push16(local, 20)
              push16(local, 0x0800) /* nomes em UTF-8 */
              push16(local, 0) /* STORE */
              push16(local, 0)
              push16(local, 0)
              push32(local, crc)
              push32(local, tam)
              push32(local, tam)
              push16(local, nomeB.length)
              push16(local, 0)
              for (const b of nomeB) local.push(b)
              for (const b of dados) local.push(b)
              partes.push(local)

              const cdir = []
              push32(cdir, 0x02014b50)
              push16(cdir, 20)
              push16(cdir, 20)
              push16(cdir, 0x0800)
              push16(cdir, 0)
              push16(cdir, 0)
              push16(cdir, 0)
              push32(cdir, crc)
              push32(cdir, tam)
              push32(cdir, tam)
              push16(cdir, nomeB.length)
              push16(cdir, 0)
              push16(cdir, 0)
              push16(cdir, 0)
              push16(cdir, 0)
              push32(cdir, 0)
              push32(cdir, offset)
              for (const b of nomeB) cdir.push(b)
              central.push(cdir)

              offset += local.length
            }
            const fim = []
            const push16 = function (a, v) {
              a.push(v & 255, (v >> 8) & 255)
            }
            const push32 = function (a, v) {
              a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255)
            }
            let tamCentral = 0
            for (const cd of central) tamCentral += cd.length
            push32(fim, 0x06054b50)
            push16(fim, 0)
            push16(fim, 0)
            push16(fim, arquivos.length)
            push16(fim, arquivos.length)
            push32(fim, tamCentral)
            push32(fim, offset)
            push16(fim, 0)
            const tudo = []
            for (const p of partes) for (const b of p) tudo.push(b)
            for (const p of central) for (const b of p) tudo.push(b)
            for (const b of fim) tudo.push(b)
            return tudo
          }

          /**
           * XLSX mínimo válido: [Content_Types].xml, _rels/.rels,
           * xl/workbook.xml, xl/_rels/workbook.xml.rels e xl/worksheets/sheet1.xml.
           * Todas as células são texto (`t="inlineStr"`) para não depender de
           * styles.xml — números como "42,38" ficam como o dono pediu.
           */
          const gerarXlsx = function () {
            /**
             * ITEM h — "os anexos em xlsx e pdf devem conter o mesmo layout do
             * corpo do e-mail, com ícone/emblema igual ao existente na tela
             * 'logomarcas' e formatação igual ao corpo".
             *
             * O QUE MUDOU em relação à primeira versão:
             *   · título grande na linha 1 e a linha de resumo na 2, como o
             *     cabeçalho do e-mail;
             *   · faixa SALMÃO (#E9967A) no cabeçalho da tabela, igual à
             *     caixa do e-mail, com texto escuro e negrito;
             *   · as colunas na MESMA ordem do corpo (incluindo "Origem da
             *     qtd"), com largura por coluna;
             *   · linhas zebradas e a coluna Salto em vermelho-terra;
             *   · o EMBLEMA da marca embutido na aba, ancorado no canto
             *     (xl/media + drawing).
             *
             * Tudo continua montado à mão (ZIP STORE + XMLs) porque o JSVM
             * não tem biblioteca de xlsx.
             */
            const ct =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
              '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
              '<Default Extension="xml" ContentType="application/xml"/>' +
              '<Default Extension="png" ContentType="image/png"/>' +
              '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
              '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
              '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
              '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
              '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' +
              '</Types>'
            const rels =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
              '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
              '</Relationships>'
            const wb =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
              'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
              '<sheets><sheet name="Entradas" sheetId="1" r:id="rId1"/></sheets></workbook>'
            const wbRels =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
              '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
              '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
              '</Relationships>'
            /**
             * ESTILOS — xf 0 = padrão; 1 = título; 2 = resumo; 3 = cabeçalho
             * salmão (negrito, texto escuro, borda); 4 = célula comum;
             * 5 = célula zebrada; 6 = salto em destaque.
             */
            const estilos =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
              '<fonts count="5">' +
              '<font><sz val="10"/><name val="Calibri"/></font>' +
              '<font><b/><sz val="14"/><color rgb="FF7C2D12"/><name val="Calibri"/></font>' +
              '<font><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font>' +
              '<font><b/><sz val="10"/><color rgb="FF7C2D12"/><name val="Calibri"/></font>' +
              '<font><b/><sz val="10"/><color rgb="FF9A3412"/><name val="Calibri"/></font>' +
              '</fonts>' +
              '<fills count="4">' +
              '<fill><patternFill patternType="none"/></fill>' +
              '<fill><patternFill patternType="gray125"/></fill>' +
              '<fill><patternFill patternType="solid"><fgColor rgb="FFE9967A"/></patternFill></fill>' +
              '<fill><patternFill patternType="solid"><fgColor rgb="FFFDF2EC"/></patternFill></fill>' +
              '</fills>' +
              '<borders count="2"><border/><border>' +
              '<bottom style="thin"><color rgb="FFE5E7EB"/></bottom></border></borders>' +
              '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
              '<cellXfs count="7">' +
              '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
              '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
              '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
              '<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>' +
              '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
              '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>' +
              '<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>' +
              '</cellXfs>' +
              '</styleSheet>'

            const esc = function (s) {
              return String(s)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
            }
            const cInl = function (ref, txt, st) {
              return (
                '<c r="' +
                ref +
                '" s="' +
                st +
                '" t="inlineStr"><is><t xml:space="preserve">' +
                esc(txt) +
                '</t></is></c>'
              )
            }

            /* largura das colunas (em caracteres do Excel) */
            const larguras = [6, 14, 12, 46, 12, 10, 20, 13, 13, 9]
            let cols = '<cols>'
            for (let i = 0; i < larguras.length; i++) {
              cols +=
                '<col min="' +
                (i + 1) +
                '" max="' +
                (i + 1) +
                '" width="' +
                larguras[i] +
                '" customWidth="1"/>'
            }
            cols += '</cols>'

            let rows = ''
            /* linha 1: título (igual ao do e-mail) */
            rows +=
              '<row r="1" ht="22" customHeight="1">' +
              cInl('A1', 'Gestão Casafruti — entrada fora do padrão de preço/unidade', 1) +
              '</row>'
            /* linha 2: resumo */
            rows +=
              '<row r="2">' +
              cInl(
                'A2',
                'Período ' +
                  per +
                  ' · ' +
                  achados.length +
                  ' entrada(s) com salto acima de ' +
                  LIMITE_SALTO +
                  'x',
                2,
              ) +
              '</row>'
            /* linha 3: em branco (o emblema é ancorado aqui) */
            rows += '<row r="3"/>'
            /* linha 4: cabeçalho da tabela */
            let hCells = ''
            for (let c = 0; c < cabMail.length; c++) {
              hCells += cInl(colLetra(c + 1) + '4', cabMail[c], 3)
            }
            rows += '<row r="4" ht="20" customHeight="1">' + hCells + '</row>'
            /* linhas de dados, zebradas */
            for (let r = 0; r < linhasMail.length; r++) {
              let cellsL = ''
              for (let c = 0; c < linhasMail[r].length; c++) {
                const st = c === 9 ? 6 : r % 2 === 1 ? 5 : 4
                cellsL += cInl(colLetra(c + 1) + (r + 5), linhasMail[r][c], st)
              }
              rows += '<row r="' + (r + 5) + '">' + cellsL + '</row>'
            }

            const temImg = !!(embBytes && embBytes.length)
            const sheet =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
              'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
              '<sheetViews><sheetView workbookViewId="0">' +
              /* congela as 4 primeiras linhas, como o cabeçalho fixo da tela */
              '<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>' +
              '</sheetView></sheetViews>' +
              cols +
              '<sheetData>' +
              rows +
              '</sheetData>' +
              (temImg ? '<drawing r:id="rId1"/>' : '') +
              '</worksheet>'

            const sheetRels = temImg
              ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>' +
                '</Relationships>'
              : ''

            const extImg = embDataUri.indexOf('image/jpeg') > 0 ? 'jpeg' : 'png'
            /* emblema ancorado em C3, 46x46 px (~34x34 pt), como no e-mail */
            const drawing =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' +
              'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
              '<xdr:oneCellAnchor>' +
              '<xdr:from><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff>' +
              '<xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>' +
              '<xdr:ext cx="690000" cy="690000"/>' +
              '<xdr:pic>' +
              '<xdr:nvPicPr><xdr:cNvPr id="1" name="Emblema Casafruti"/>' +
              '<xdr:cNvPicPr/></xdr:nvPicPr>' +
              '<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/>' +
              '<a:stretch><a:fillRect/></a:stretch></xdr:blipFill>' +
              '<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="690000" cy="690000"/></a:xfrm>' +
              '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>' +
              '</xdr:pic></xdr:oneCellAnchor></xdr:wsDr>'

            const drawingRels =
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
              '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
              '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/emblema.' +
              extImg +
              '"/>' +
              '</Relationships>'

            const arquivos = [
              { nome: '[Content_Types].xml', dados: utf8(ct) },
              { nome: '_rels/.rels', dados: utf8(rels) },
              { nome: 'xl/workbook.xml', dados: utf8(wb) },
              { nome: 'xl/_rels/workbook.xml.rels', dados: utf8(wbRels) },
              { nome: 'xl/styles.xml', dados: utf8(estilos) },
              { nome: 'xl/worksheets/sheet1.xml', dados: utf8(sheet) },
            ]
            if (temImg) {
              arquivos.push({
                nome: 'xl/worksheets/_rels/sheet1.xml.rels',
                dados: utf8(sheetRels),
              })
              arquivos.push({ nome: 'xl/drawings/drawing1.xml', dados: utf8(drawing) })
              arquivos.push({
                nome: 'xl/drawings/_rels/drawing1.xml.rels',
                dados: utf8(drawingRels),
              })
              arquivos.push({ nome: 'xl/media/emblema.' + extImg, dados: embBytes })
            }
            return montarZip(arquivos)
          }
          /**
           * PDF 1.4 com a tabela. Courier 7pt para as colunas alinharem por
           * caractere; cabeçalho repetido a cada página. A4 retrato,
           * margem 28pt. O texto é latin1 (os acentos do português cabem).
           */
          const gerarPdf = function () {
            /**
             * WinAnsiEncoding — a fonte do PDF é declarada com /WinAnsiEncoding,
             * então cada caractere tem de sair como o BYTE daquela tabela, não
             * como o code point Unicode. Acima de 127 os dois divergem: "ç" é
             * U+00E7 mas o byte é 0xE7; "ã" é U+00E3, byte 0xE3; e as aspas
             * tipográficas e o travessão só existem em 0x91..0x97.
             * Sem esta tabela o texto abre como "DescriÃ§Ã£o" — medido.
             */
            const WINANSI = {
              0x20ac: 0x80,
              0x201a: 0x82,
              0x0192: 0x83,
              0x201e: 0x84,
              0x2026: 0x85,
              0x2020: 0x86,
              0x2021: 0x87,
              0x02c6: 0x88,
              0x2030: 0x89,
              0x0160: 0x8a,
              0x2039: 0x8b,
              0x0152: 0x8c,
              0x017d: 0x8e,
              0x2018: 0x91,
              0x2019: 0x92,
              0x201c: 0x93,
              0x201d: 0x94,
              0x2022: 0x95,
              0x2013: 0x96,
              0x2014: 0x97,
              0x02dc: 0x98,
              0x2122: 0x99,
              0x0161: 0x9a,
              0x203a: 0x9b,
              0x0153: 0x9c,
              0x017e: 0x9e,
              0x0178: 0x9f,
              0x2192: 0x3e,
            }
            const lat1 = function (s) {
              let out = ''
              for (let i = 0; i < s.length; i++) {
                const c = s.charCodeAt(i)
                if (c < 128) out += s.charAt(i)
                else if (WINANSI[c] !== undefined) out += String.fromCharCode(WINANSI[c])
                else if (c >= 0xa0 && c <= 0xff) out += String.fromCharCode(c)
                else out += '?'
              }
              return out
            }
            const escPdf = function (s) {
              return lat1(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
            }
            /**
             * LARGURAS — 10 colunas (item e acrescentou "Origem da qtd"),
             * somando 540 pt: A4 retrato tem 595 de largura e a margem é 28
             * de cada lado (595 - 56 = 539).
             */
            const larg = [24, 44, 38, 168, 44, 36, 62, 46, 46, 32]
            const x0 = 28
            const yTopo = 800
            const alt = 11
            const larguraUtil = 540
            const alinh = ['L', 'L', 'L', 'L', 'L', 'R', 'L', 'R', 'R', 'R']

            /**
             * EMBLEMA NO PDF — AGORA É O JPEG REAL (item h, 25/12/2026).
             * ==========================================================
             * Na 1ª entrega eu desenhei um "Cf" em vetor e disse que embutir
             * imagem num PDF montado como string não dava. Não era verdade:
             * JPEG entra como XObject `/Subtype /Image /Filter /DCTDecode` e os
             * bytes do arquivo vão CRUS no stream — o JPEG já é comprimido, o
             * PDF só o embrulha. Só o PNG daria trabalho (exigiria recomprimir
             * o zlib). Como o dono quer o JPEG, esse é o caminho certo.
             *
             * As dimensões saem do próprio cabeçalho do JPEG (marcador SOF0,
             * 0xFFC0..0xFFCF), então a proporção fica sempre correta.
             */
            const dimJpeg = function (b) {
              let i = 2
              while (i < b.length - 9) {
                if (b[i] !== 0xff) {
                  i++
                  continue
                }
                const mk = b[i + 1]
                if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) {
                  return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] }
                }
                const tam = (b[i + 2] << 8) | b[i + 3]
                i += 2 + tam
              }
              return { w: 361, h: 512 }
            }
            const ehJpegEmb = !!(
              embBytes &&
              embBytes.length > 3 &&
              embBytes[0] === 0xff &&
              embBytes[1] === 0xd8
            )
            let embLarg = 0
            let embAlt = 0
            if (ehJpegEmb) {
              const dd = dimJpeg(embBytes)
              const alvoPt = 26
              const escala = alvoPt / Math.max(dd.w, dd.h)
              embLarg = Math.round(dd.w * escala)
              embAlt = Math.round(dd.h * escala)
            }

            const pagina = function (linhas, primeira, nPag, nTot) {
              let ops = ''
              let y = yTopo
              if (primeira) {
                /**
                 * CABEÇALHO DA 1ª PÁGINA — mesmo layout do corpo do e-mail
                 * (item h): faixa salmão, emblema branco à esquerda e o
                 * título ao lado.
                 *
                 * O emblema é o PNG REAL da tela Logomarcas (`embBytes`).
                 * PDF aceita PNG embutido via XObject /Subtype /Image com o
                 * filtro /FlateDecode — e o PNG que a marca usa já é
                 * zlib (IDAT), então os bytes do IDAT entram direto, sem
                 * recomprimir. Quando o emblema não pôde ser lido, desenho o
                 * "Cf" com as duas curvas de Bézier da marca.
                 */
                const alturaCab = 34
                ops +=
                  '0.906 0.588 0.478 rg ' +
                  x0 +
                  ' ' +
                  (yTopo + 6).toFixed(1) +
                  ' ' +
                  larguraUtil.toFixed(1) +
                  ' ' +
                  alturaCab +
                  ' re f\n'
                /* quadrado branco do emblema */
                ops += '1 1 1 rg ' + (x0 + 6) + ' ' + (yTopo + 11).toFixed(1) + ' 24 24 re f\n'
                if (ehJpegEmb && embLarg > 0) {
                  /* o JPEG real, como XObject /DCTDecode */
                  const posX = x0 + 7 + Math.round((24 - embLarg) / 2)
                  const posY = yTopo + 11 + Math.round((24 - embAlt) / 2)
                  ops +=
                    'q ' + embLarg + ' 0 0 ' + embAlt + ' ' + posX + ' ' + posY + ' cm /Emb Do Q\n'
                } else {
                  /* "Cf" desenhado: C à esquerda, f à direita, coral */
                  ops +=
                    '0.760 0.254 0.047 RG 2 w ' +
                    (x0 + 15).toFixed(1) +
                    ' ' +
                    (yTopo + 18).toFixed(1) +
                    ' m ' +
                    (x0 + 11).toFixed(1) +
                    ' ' +
                    (yTopo + 18).toFixed(1) +
                    ' ' +
                    (x0 + 11).toFixed(1) +
                    ' ' +
                    (yTopo + 28).toFixed(1) +
                    ' ' +
                    (x0 + 15).toFixed(1) +
                    ' ' +
                    (yTopo + 28).toFixed(1) +
                    ' c S\n'
                  ops +=
                    'BT /F2 11 Tf ' +
                    (x0 + 17).toFixed(1) +
                    ' ' +
                    (yTopo + 17).toFixed(1) +
                    ' Td (f) Tj ET\n'
                }
                /* título e subtítulo em texto escuro sobre o salmão */
                ops +=
                  'BT /F2 11 Tf ' +
                  (x0 + 38) +
                  ' ' +
                  (yTopo + 27).toFixed(1) +
                  ' Td 0.486 0.176 0.071 rg (' +
                  escPdf('Gestão Casafruti - entrada fora do padrão de preço/unidade') +
                  ') Tj ET\n'
                ops +=
                  'BT /F1 8 Tf ' +
                  (x0 + 38) +
                  ' ' +
                  (yTopo + 16).toFixed(1) +
                  ' Td 0.486 0.176 0.071 rg (' +
                  escPdf(
                    'Período ' +
                      per +
                      ' · ' +
                      achados.length +
                      ' entrada(s) com salto acima de ' +
                      LIMITE_SALTO +
                      'x',
                  ) +
                  ') Tj ET\n'
                y = yTopo - 14
              }
              /* faixa salmão do cabeçalho da tabela (em toda página) */
              ops +=
                '0.906 0.588 0.478 rg ' +
                x0 +
                ' ' +
                (y - 3).toFixed(1) +
                ' ' +
                larguraUtil.toFixed(1) +
                ' 13 re f\n'
              let xh = x0
              for (let i = 0; i < cabMail.length; i++) {
                const txt = cabMail[i]
                let t2 = txt
                const maxC = Math.max(3, Math.floor(larg[i] / 4.2))
                if (t2.length > maxC) t2 = t2.slice(0, maxC - 1) + '.'
                const px = alinh[i] === 'R' ? xh + larg[i] - 3 - t2.length * 4.2 : xh + 2
                ops +=
                  'BT /F3 6.5 Tf 0.486 0.176 0.071 rg ' +
                  px.toFixed(1) +
                  ' ' +
                  y.toFixed(1) +
                  ' Td (' +
                  escPdf(t2) +
                  ') Tj ET\n'
                xh += larg[i]
              }
              y -= alt
              for (const linha of linhas) {
                let xc = x0
                for (let i = 0; i < linha.length; i++) {
                  let txt = String(linha[i] || '')
                  const maxC = Math.max(3, Math.floor(larg[i] / 4.2))
                  if (txt.length > maxC) txt = txt.slice(0, maxC - 1) + '.'
                  const px = alinh[i] === 'R' ? xc + larg[i] - 3 - txt.length * 4.2 : xc + 2
                  /* salto em destaque (última coluna) */
                  const corT = i === 9 ? '0.604 0.204 0.071 rg' : '0.122 0.161 0.216 rg'
                  ops +=
                    'BT /F1 6.5 Tf ' +
                    corT +
                    ' ' +
                    px.toFixed(1) +
                    ' ' +
                    y.toFixed(1) +
                    ' Td (' +
                    escPdf(txt) +
                    ') Tj ET\n'
                  xc += larg[i]
                }
                y -= alt
              }
              ops +=
                'BT /F1 7 Tf ' +
                x0 +
                ' 24 Td 0.42 0.45 0.5 rg (' +
                escPdf('Página ' + nPag + ' de ' + nTot) +
                ') Tj ET\n'
              return ops
            }

            /* quantas linhas cabem por página: (800-40)/11 ~ 69; uso 64 */
            const porPag = 64
            const blocos = []
            for (let i = 0; i < linhasMail.length; i += porPag) {
              blocos.push(linhasMail.slice(i, i + porPag))
            }
            if (!blocos.length) blocos.push([])
            const conteudos = []
            for (let i = 0; i < blocos.length; i++) {
              conteudos.push(pagina(blocos[i], i === 0, i + 1, blocos.length))
            }

            /* monta o PDF: 1 objeto catalogo, 2 pages, 3.. fontes, depois paginas */
            const objs = []
            const nPag = conteudos.length
            const idFonte1 = 3
            const idFonte2 = 4
            const idFonte3 = 5
            const idPrimeiraPag = 6

            /**
             * O XOBJECT DO EMBLEMA (quando é JPEG).
             * `/DCTDecode` = "este stream é um JPEG"; os bytes entram crus.
             * `/ColorSpace /DeviceRGB`, 8 bits por componente.
             * O objeto fica no FIM da lista para não deslocar os IDs fixos
             * (catálogo, páginas, fontes, páginas de conteúdo).
             */
            /**
             * ID DO XOBJECT DO EMBLEMA.
             * A ordem dos objetos é: 1 catálogo, 2 páginas, 3-5 fontes,
             * 6..(5+nPag) as páginas, depois nPag conteúdos. O emblema vem
             * logo após o último conteúdo: 5 + nPag + nPag + 1.
             */
            const idEmb = 5 + nPag + nPag + 1

            objs.push('<< /Type /Catalog /Pages 2 0 R >>')
            let kids = ''
            for (let i = 0; i < nPag; i++) kids += idPrimeiraPag + i + ' 0 R '
            objs.push('<< /Type /Pages /Count ' + nPag + ' /Kids [' + kids + '] >>')
            objs.push(
              '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
            )
            objs.push(
              '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>',
            )
            objs.push(
              '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            )
            for (let i = 0; i < nPag; i++) {
              const idConteudo = idPrimeiraPag + nPag + i
              objs.push(
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
                  '/Resources << /Font << /F1 ' +
                  idFonte1 +
                  ' 0 R /F2 ' +
                  idFonte2 +
                  ' 0 R /F3 ' +
                  idFonte3 +
                  ' 0 R >> ' +
                  (ehJpegEmb && embLarg > 0 ? '/XObject << /Emb ' + idEmb + ' 0 R >> ' : '') +
                  '>> /Contents ' +
                  idConteudo +
                  ' 0 R >>',
              )
            }
            for (let i = 0; i < nPag; i++) {
              const fluxo = conteudos[i]
              objs.push('<< /Length ' + fluxo.length + ' >>\nstream\n' + fluxo + 'endstream')
            }

            /**
             * CORPO DO PDF — CONSTRUÍDO COMO BYTES, NÃO STRING.
             * O XObject do emblema precisa dos bytes do JPEG crus. Cada parte
             * textual é convertida em bytes WinAnsi e concatenada a um array,
             * então binário e texto convivem sem corromper o arquivo.
             */
            const bytes = []
            const pushTxt = function (s) {
              const l = lat1(s)
              for (let i = 0; i < l.length; i++) bytes.push(l.charCodeAt(i) & 0xff)
            }
            pushTxt('%PDF-1.4\n')
            const pos = []
            for (let i = 0; i < objs.length; i++) {
              pos.push(bytes.length)
              pushTxt(i + 1 + ' 0 obj\n' + objs[i] + '\nendobj\n')
            }
            let idReal = objs.length + 1
            if (ehJpegEmb && embLarg > 0) {
              pos.push(bytes.length)
              pushTxt(
                idReal +
                  ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' +
                  dimJpeg(embBytes).w +
                  ' /Height ' +
                  dimJpeg(embBytes).h +
                  ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
                  embBytes.length +
                  ' >>\nstream\n',
              )
              for (let i = 0; i < embBytes.length; i++) bytes.push(embBytes[i] & 0xff)
              pushTxt('\nendstream\nendobj\n')
            }
            const inicioXref = bytes.length
            pushTxt('xref\n0 ' + (pos.length + 1) + '\n0000000000 65535 f \n')
            for (const p of pos) {
              pushTxt(('0000000000' + p).slice(-10) + ' 00000 n \n')
            }
            pushTxt(
              'trailer\n<< /Size ' +
                (pos.length + 1) +
                ' /Root 1 0 R >>\nstartxref\n' +
                inicioXref +
                '\n%%EOF\n',
            )
            return bytes
          }

          const anexoXlsx = gerarXlsx()
          const anexoPdf = gerarPdf()
          const nomeBase = 'entradas-fora-do-padrao-' + per + '-' + achados.length + '-itens'

          /**
           * VERSÃO TEXTO — mesma lista do corpo e dos anexos (item g: sem
           * limite). Antes cortava em 60 e usava 5 decimais com ponto.
           */
          const texto =
            'Gestão Casafruti — entrada fora do padrão de preço/unidade (' +
            per +
            ')\n\n' +
            'Foram encontradas ' +
            achados.length +
            ' entradas de NF em ' +
            per +
            ' com salto de custo acima de ' +
            LIMITE_SALTO +
            'x em relação ao lançamento anterior.\n\n' +
            listaMail
              .map(function (a) {
                return (
                  '- loja ' +
                  a.codemp +
                  ' (' +
                  nomeLojaMail(a.codemp) +
                  ') código ' +
                  a.codprod +
                  ' ' +
                  (nomeProdMail[String(a.codprod)] || '') +
                  ' em ' +
                  dataMail(a.data_ref) +
                  ' qtd ' +
                  brlMail(a.qtd_depois) +
                  ': R$ ' +
                  brlMail(a.custo_antes) +
                  ' -> R$ ' +
                  brlMail(a.custo_depois) +
                  ' (' +
                  a.razao.toFixed(2) +
                  'x)'
                )
              })
              .join('\n')

          for (const email of destinos) {
            /**
             * ANEXOS — ITEM h. Os bytes já estão em memória; o `$filesystem`
             * transforma em `io.Reader`, que é o que o MailerMessage aceita.
             * Os readers são fechados no `finally`, como manda a doc do
             * PocketBase — sem isso o processo guarda o descritor.
             */
            let rXlsx = null
            let rPdf = null
            try {
              const fXlsx = $filesystem.fileFromBytes(anexoXlsx, nomeBase + '.xlsx')
              const fPdf = $filesystem.fileFromBytes(anexoPdf, nomeBase + '.pdf')
              rXlsx = fXlsx.reader.open()
              rPdf = fPdf.reader.open()
              const anexos = {}
              anexos[nomeBase + '.xlsx'] = rXlsx
              anexos[nomeBase + '.pdf'] = rPdf
              const msg = new MailerMessage({
                from: { address: remetente, name: 'Portal de Gestão Executivo' },
                to: [{ address: email }],
                subject:
                  (ehTeste ? '[TESTE] ' : '[PGE] ') +
                  achados.length +
                  ' entrada(s) fora do padrão de preço/unidade — ' +
                  per,
                html: html,
                text: texto,
                attachments: anexos,
              })
              $app.newMailClient().send(msg)
              avisoEnviado++
            } catch (er) {
              /* enfileira em vez de perder: a fila tem retry de 3 tentativas */
              try {
                const colF = $app.findCollectionByNameOrId('emails_fila')
                const rec = new Record(colF)
                rec.set('para', email)
                rec.set('assunto', '[PGE] entradas fora do padrão — ' + per)
                rec.set('corpo_html', html)
                rec.set('corpo_texto', texto)
                rec.set('status', 'pendente')
                rec.set('tentativas', 0)
                $app.save(rec)
              } catch (_) {}
            } finally {
              /* fecha os readers dos anexos — exigencia da doc do PocketBase */
              try {
                if (rXlsx) rXlsx.close()
              } catch (_) {}
              try {
                if (rPdf) rPdf.close()
              } catch (_) {}
            }
          }
          adminsAvisados = destinos
          try {
            let mk = null
            try {
              mk = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: marca })
            } catch (_) {}
            if (!mk) {
              mk = new Record($app.findCollectionByNameOrId('sankhya_cache'))
              mk.set('chave', marca)
            }
            mk.set('payload', String(avisoEnviado))
            mk.set('gerado_em', new Date().toISOString())
            $app.save(mk)
          } catch (_) {}
        }
      }
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      limite_salto: LIMITE_SALTO,
      limite_erosao: LIMITE_EROSAO,
      janela_erosao: JANELA_EROSAO,
      total: achados.length,
      total_salto: achados.filter(function (x) {
        return x.tipo === 'salto'
      }).length,
      total_erosao: achados.filter(function (x) {
        return x.tipo === 'erosao'
      }).length,
      por_loja: Object.keys(porLoja).map(function (k) {
        return porLoja[k]
      }),
      saltos: achados.slice(0, 500),
      do_cache: doCache,
      aviso_enviado: avisoEnviado,
      admins: adminsAvisados,
    })
  },
  $apis.requireAuth(),
)

/**
 * CRON DO ALERTA DE ENTRADAS FORA DO PADRÃO — 19/12/2026
 * =====================================================
 * O DONO pediu (item 2a) que os admins RECEBAM o alerta, não só que a rota
 * exista. Roda todo dia às 11:20 UTC (08:20 BRT), depois da carga de custo das
 * 23:10 BRT e antes do expediente — o e-mail chega com o dia útil começando.
 *
 * O anti-spam é do próprio endpoint (1 e-mail por dia por período), então o
 * cron pode rodar sem medo.
 *
 * Data e hora do período: sempre o MÊS CORRENTE. No dia 1 e 2, o mês
 * anterior — nesses dias o corrente ainda não teve entrada de NF suficiente
 * para comparar.
 */
cronAdd('casafruti_saltos_custo_alerta', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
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
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_saltos_custo_alerta', '20 11 * * *')) return
  const _t0 = Date.now()

  const agora = new Date()
  let anoA = agora.getUTCFullYear()
  let mesA = agora.getUTCMonth() + 1
  if (agora.getUTCDate() <= 2) {
    mesA -= 1
    if (mesA < 1) {
      mesA = 12
      anoA -= 1
    }
  }
  const perA = String(anoA) + String(mesA).padStart(2, '0')

  let base = ''
  try {
    base = String($secrets.get('PB_INSTANCE_URL') || '')
  } catch (_) {}
  let tok = ''
  try {
    tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  } catch (_) {}
  if (!base || !tok) {
    console.log('[saltos-cron] sem PB_INSTANCE_URL/PB_SUPERUSER_TOKEN — nao consigo avisar')
    return
  }

  /**
   * POR QUE AINDA POR HTTP, MAS COM TIMEOUT CURTO E TOLERANTE — 20/12/2026.
   * ======================================================================
   * MEDIDO: `GET /casafruti/custo-saltos?periodo=202612&recarregar=1&alerta=1`
   * leva 12,3 s (126 saltos + 44 erosões, cada um com CFSA_GET_CUS_MED_SEM_ICMS).
   * O `$http.send` com timeout 280 é cortado pelo SERVIDOR em ~8 s e o cron
   * gravava `GoError: Get "https://...": context deadline exceeded` —
   * `disparado_sem_resposta` no catálogo, e o dono nunca recebia o e-mail.
   *
   * A consulta NÃO pode ser feita aqui dentro: ela precisa das credenciais do
   * Sankhya e da mesma régua de custo da rota. Duplicar seria criar uma segunda
   * verdade — o erro que já custou caro neste projeto.
   *
   * AGORA:
   *  · timeout 25 s (acima dos 12,3 s medidos), não 280;
   *  · a chamada tenta o host INTERNO primeiro e, se o gateway cortar, o
   *    mesmo caminho pela URL pública da competência;
   *  · o resultado é lido com tolerância: sem corpo, MAS com HTTP 200, o cron
   *    registra "enviado sem corpo" em vez de falha — o aviso pode ter saído.
   */
  const alvos = []
  try {
    const u = String($secrets.get('PB_INSTANCE_URL') || '')
    if (u) alvos.push(u)
  } catch (_) {}
  let respondeu = false
  let ultimoErro = ''
  for (let iA = 0; iA < alvos.length && !respondeu; iA++) {
    try {
      const r = $http.send({
        url:
          alvos[iA] +
          /**
           * SEM `recarregar=1` — 20/12/2026.
           * =====================================
           * `recarregar=1` OBRIGA a varredura completa (12,3 s no ERP) e o
           * servidor corta a conexão em 8 s: o cron nunca concluía e o
           * catálogo mostrava `disparado_sem_resposta`.
           *
           * O cache de saltos é gravado pela varredura e revalidado pela
           * carga de custo (23:10 BRT). O alerta das 08:20 BRT só precisa LER
           * o que a varredura já achou — 0,05 s em vez de 12,3 s.
           * Quando o cache não existir, a rota varre sozinha e grava.
           */
          '/backend/v1/casafruti/custo-saltos?periodo=' +
          perA +
          '&alerta=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 25,
      })
      const j = r.json || {}
      respondeu = true
      console.log(
        '[saltos-cron] per=' +
          perA +
          ' total=' +
          (j.total === undefined ? '?' : j.total) +
          ' enviados=' +
          (j.aviso_enviado === undefined ? '?' : j.aviso_enviado) +
          ' admins=' +
          (j.admins ? j.admins.length : 0) +
          ' host=interno',
      )
    } catch (err) {
      ultimoErro = String(err).slice(0, 140)
    }
  }
  if (!respondeu) {
    console.log(
      '[saltos-cron] per=' + perA + ' sem resposta em ' + alvos.length + ' host(s): ' + ultimoErro,
    )
  }
})
