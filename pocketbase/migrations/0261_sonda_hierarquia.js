/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — hierarquia REAL do ERP vs a gravada (15/12/2026)
 * ======================================================
 * Descoberta: BOVINO (codgrupo 100200) está gravado com `codgrupai = 100000`
 * (AÇOUGUE), mas a tela o apresenta dentro de HORTIFRUTI. Uma das duas está
 * errada, e eu preciso saber qual antes de mexer em qualquer coisa.
 *
 * Confirmado até aqui:
 *   · HORTIFRUTI (10000) fatura R$ 2.713.658,77 e tem 60 registros de filho;
 *   · AÇOUGUE (100000) fatura R$ 1.061.344,98, 58,82% de CMV;
 *   · BOVINO tem R$ 215.841,01 de venda, R$ 140.988,94 de custo = 65,32%.
 *
 * Se `codgrupai` estiver errado em vários grupos, o nível 2 mostra subgrupo no
 * pai errado — e o total do pai continua certo (a soma é por produto), mas a
 * lista de subgrupos fica trocada.
 *
 * Esta sonda consulta o TGFGRU no ERP e compara com o que está gravado.
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const out = { total_erp: 0, divergentes: [], iguais: 0, sem_no_erp: [] }

    /* --- hierarquia oficial do ERP --- */
    let mapaErp = {}
    let nomeErp = {}
    try {
      const edge = String($secrets.get('PGE_EDGE_URL') || '')
      const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
      let cred = null
      try {
        const cfg = app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfg) {
          let cc = {}
          try {
            const s = cfg.getString('config')
            if (s) cc = JSON.parse(s)
          } catch (_) {}
          const limpo = function (v) {
            const t = String(v || '').trim()
            return t && t.indexOf('•') === -1 ? t : ''
          }
          cred = {
            base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}

      if (edge && sec && cred && cred.x_token) {
        const r = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: {
                  sql: 'SELECT CODGRUPOPROD, DESCRGRUPOPROD, CODGRUPAI FROM TGFGRU',
                },
              },
            },
          }),
          timeout: 150,
        })
        if (r.statusCode === 200) {
          const dd = r.json || {}
          const rb = (dd.data && dd.data.responseBody) || {}
          for (const row of rb.rows || []) {
            const cod = Number(row[0])
            const pai = Number(row[2])
            if (cod) {
              mapaErp[String(cod)] = pai > 0 ? pai : 0
              nomeErp[String(cod)] = String(row[1] || '')
              out.total_erp++
            }
          }
        } else {
          out.erro_http = r.statusCode
        }
      } else {
        out.erro_credencial = { edge: !!edge, sec: !!sec, cred: !!cred }
      }
    } catch (e) {
      out.erro = String(e).slice(0, 120)
    }

    /* --- compara com o gravado, nos filhos --- */
    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '202612' && nivel = 'filho'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = String(x.getInt('codgrupo'))
        const gravado = x.getInt('codgrupai')
        if (!(cod in mapaErp)) {
          if (out.sem_no_erp.length < 15)
            out.sem_no_erp.push({ cod: cod, nome: String(x.getString('grupo')) })
          continue
        }
        const oficial = mapaErp[cod]
        if (Number(gravado) === Number(oficial)) out.iguais++
        else {
          if (out.divergentes.length < 30) {
            out.divergentes.push({
              cod: cod,
              nome: String(x.getString('grupo')),
              gravado: gravado,
              oficial: oficial,
              nome_gravado_pai: '',
              nome_oficial_pai: nomeErp[String(oficial)] || '',
              fat: Math.round((Number(x.getFloat('fat_mes')) || 0) * 100) / 100,
            })
          }
        }
      }
      break
    }

    /* nome do pai gravado, para leitura humana */
    for (const d of out.divergentes) {
      try {
        const p = app.findFirstRecordByFilter(
          'casafruti_grupo_metricas',
          "periodo = '202612' && nivel = 'pai' && codgrupo = " + d.gravado,
        )
        d.nome_gravado_pai = String(p.getString('grupo'))
      } catch (_) {}
    }

    out.qtd_divergentes = out.divergentes.length
    throw new Error('HIERARQUIA::' + JSON.stringify(out))
  },
  function (app) {},
)
