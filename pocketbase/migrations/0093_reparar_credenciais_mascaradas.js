// ============================================================================
// 0093 — REPARA CREDENCIAIS SANKHYA GRAVADAS COM MÁSCARA
//
// CONTEXTO (27/11/2026)
// O GET de config devolvia a credencial MASCARADA ("4cc18a••••••••708f") e o
// POST usava `startsWith('••••')` para decidir se era máscara. Como a máscara
// começa com caracteres REAIS, o teste falhava e a máscara era gravada por
// cima da credencial verdadeira a cada salvamento.
//
// Resultado: os registros 'sankhya' e 'sankhya_casafruti' ficaram com valor
// LITERAL contendo "•", e a autenticação passou a falhar para sempre — não
// havia como o usuário consertar pela tela, porque salvar de novo repetia o
// estrago.
//
// O QUE ESTA MIGRAÇÃO FAZ
// Limpa APENAS os campos que contenham "•" (ou seja, os que foram corrompidos),
// deixando-os vazios para que o usuário digite a credencial real uma única vez.
// Não toca em campo válido: se `client_id` está íntegro, fica como está.
//
// O código já foi corrigido junto (o teste agora é `indexOf('•') >= 0`), então
// depois desta reparação o problema não volta.
// ============================================================================

migrate(
  (app) => {
    const campos = ['client_id', 'client_secret', 'appkey', 'token', 'x_token', 'password', 'user']
    const alvos = ['sankhya', 'sankhya_casafruti']

    for (const alvo of alvos) {
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('integracoes_config', "integracao = '" + alvo + "'")
      } catch (_) {
        continue
      }
      if (!rec) continue

      let cfg = {}
      try {
        const bruto = rec.getString('config')
        if (bruto) cfg = JSON.parse(bruto)
      } catch (_) {
        try {
          const o = rec.get('config')
          if (o && typeof o === 'object') cfg = o
        } catch (_) {}
      }

      let mudou = false
      for (const c of campos) {
        const v = cfg[c]
        if (v && String(v).indexOf('•') >= 0) {
          console.log('[0093] ' + alvo + '.' + c + ' estava mascarado — limpando')
          cfg[c] = ''
          mudou = true
        }
      }

      if (mudou) {
        rec.set('config', cfg)
        app.save(rec)
        console.log('[0093] ' + alvo + ' reparado')
      } else {
        console.log('[0093] ' + alvo + ' sem mascara — intacto')
      }
    }
  },
  (app) => {
    // rollback: as credenciais mascaradas não têm valor recuperável
    console.log('[0093] rollback: nada a restaurar')
  },
)
