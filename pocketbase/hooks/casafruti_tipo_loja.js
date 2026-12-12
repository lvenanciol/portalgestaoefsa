/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CFAT — TIPO DE LOJA (NSS / SSS) — 12/12/2026
// GET /backend/v1/casafruti/tipo-loja
// ============================================================================
//
// PEDIDO DO DONO (item a):
//   "Incluir filtro popover chamado 'tipo loja' à direita do filtro 'período'
//    que deve listar opções 'NSS', 'SSS' e 'TODAS' onde:
//      NSS   = lojas não existentes no ano anterior, ou seja, não são
//              comparáveis com o mês/ano atual e estão marcadas na
//              TGFPAR.AD_LOJANOVA = 'S'
//      SSS   = lojas existentes no ano anterior, ou seja, são comparáveis
//              com o mês/ano atual e estão marcadas em TGFPAR.AD_LOJANOVA = 'N'
//      TODAS = lojas 'SSS' e 'NSS' juntas"
//
// POR QUE UM ARQUIVO NOVO
// -----------------------
// `casafruti_grupos_arvore.js` tem 256 KB / 6.047 linhas e editar por patch
// nele já custou a rota duas vezes (12/12). Aqui a lógica vive separada:
// este arquivo NÃO importa nada do outro e NÃO altera nada nele.
//
// O QUE ENTREGA
// -------------
//   1. A lista de lojas com a classificação NSS/SSS (o que o popover exibe)
//   2. Os totais de faturamento do período, já filtrados por tipo loja
//      (o que os cards mostram quando o filtro muda)
//
// FONTE DE VERDADE
// ----------------
// `TSIEMP.CODPARC` → `TGFPAR.AD_LOJANOVA` no ERP da Casafruti.
// MEDIDO em 12/12/2026: 15 parceiros com 'S' (todas lojas/bandeiras novas:
// CASAFRUTI CONDE DE BONFIM, 55-CR-CBF, 56-ST-SPA, 57-ST-BDJ, 60-EB-MLR,
// 73-EB-PCT, 75-EB-NVB, 76-ATV-ATL, 77-EB-SNT, 82-EB-MTP, 83-EB-JCB,
// 84-ST-MRT, 85-EB-CGD, 86-ATV-FND, EB-PRM PLUS) e 22.909 com 'N'.
//
// A tabela local `casafruti_loja_tipo` é ESPELHO (migração 0220), não fonte:
// se uma loja mudar de classificação no ERP, `?recarregar=1` atualiza.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/tipo-loja',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const recarregar = String(q.recarregar || '') === '1'

    // ------------------------------------------------------------------
    // 1. A CLASSIFICAÇÃO — lida do espelho local, alimentado pelo ERP
    // ------------------------------------------------------------------
    function lerEspelho() {
      const out = []
      try {
        let pg = 0
        while (pg < 5) {
          const lote = $app.findRecordsByFilter(
            'casafruti_loja_tipo',
            'codemp > 0',
            'codemp',
            500,
            pg * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            out.push({
              codemp: r.getInt('codemp'),
              loja: r.getString('loja'),
              nova: r.getBool('loja_nova'),
            })
          }
          if (lote.length < 500) break
          pg++
        }
      } catch (err) {
        console.log('[tipo-loja] espelho indisponível: ' + String(err).slice(0, 120))
      }
      return out
    }

    let lojas = lerEspelho()

    // ------------------------------------------------------------------
    // 2. SEM ESPELHO (ou recarregar=1) — vai ao ERP e regrava
    // ------------------------------------------------------------------
    const precisaErp = recarregar || lojas.length === 0
    let fonte = precisaErp ? 'erp' : 'espelho'
    let erroErp = ''

    if (precisaErp) {
      const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
      const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')

      let cred = null
      try {
        const cfg = $app.findFirstRecordByFilter(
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
            return t && t.indexOf('\u2022') === -1 ? t : ''
          }
          cred = {
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}

      if (edgeUrl && edgeSecret && cred && cred.x_token) {
        try {
          const sql =
            "SELECT E.CODEMP, E.RAZAOABREV, E.CODPARC, NVL(P.AD_LOJANOVA,'N') " +
            'FROM TSIEMP E LEFT JOIN TGFPAR P ON P.CODPARC = E.CODPARC ' +
            'WHERE E.CODEMP BETWEEN 1 AND 13 ORDER BY E.CODEMP'

          const res = $http.send({
            url: edgeUrl,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: cred,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: 60,
          })

          if (res.statusCode === 200) {
            const d = res.json || {}
            const rb = (d.data && d.data.responseBody) || {}
            const rows = rb.rows || []
            if (rows.length) {
              lojas = []
              for (const row of rows) {
                const ce = Number(row[0])
                if (!ce) continue
                const nova = String(row[3] || 'N').toUpperCase() === 'S'
                lojas.push({
                  codemp: ce,
                  loja: String(row[1] || 'Empresa ' + ce).trim(),
                  nova: nova,
                })
                // regrava o espelho (best-effort)
                try {
                  let reg = null
                  try {
                    reg = $app.findFirstRecordByFilter('casafruti_loja_tipo', 'codemp = ' + ce)
                  } catch (_) {}
                  if (!reg) {
                    const col = $app.findCollectionByNameOrId('casafruti_loja_tipo')
                    reg = new Record(col)
                    reg.set('codemp', ce)
                  }
                  reg.set('loja', String(row[1] || '').trim())
                  reg.set('codparc', Number(row[2]) || 0)
                  reg.set('loja_nova', nova)
                  $app.save(reg)
                } catch (_sv) {}
              }
              fonte = 'erp'
            } else {
              erroErp = String((d.data && d.data.statusMessage) || 'ERP sem linhas')
            }
          } else {
            erroErp = 'edge ' + res.statusCode
          }
        } catch (err) {
          erroErp = String(err).slice(0, 140)
        }
      } else {
        erroErp = 'integração Sankhya não configurada'
      }
    }

    // ------------------------------------------------------------------
    // 3. TOTAIS POR TIPO — lidos das tabelas locais de métricas
    // ------------------------------------------------------------------
    //
    // `casafruti_grupo_metricas` guarda por (periodo, codemp, nivel, codgrupo).
    // Somo só o nível 'pai' para não contar o mesmo faturamento duas vezes
    // (o nível 'filho' é um recorte do pai).
    const ano = parseInt(String(q.ano || new Date().getFullYear()), 10)
    const mes = parseInt(String(q.mes || new Date().getMonth() + 1), 10)
    const per = String(ano) + String(mes).padStart(2, '0')

    const novasSet = {}
    for (const l of lojas) if (l.nova) novasSet[String(l.codemp)] = true

    const porEmpresa = {}
    let erroTotais = ''
    try {
      let pg = 0
      while (pg < 20) {
        const lote = $app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + per + "' && nivel = 'pai'",
          'codemp',
          500,
          pg * 500,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const ce = String(r.getInt('codemp'))
          if (!porEmpresa[ce]) porEmpresa[ce] = { mes: 0, aa: 0, ma: 0 }
          porEmpresa[ce].mes += Number(r.getFloat('fat_mes')) || 0
          porEmpresa[ce].aa += Number(r.getFloat('fat_aa')) || 0
          porEmpresa[ce].ma += Number(r.getFloat('fat_ma')) || 0
        }
        if (lote.length < 500) break
        pg++
      }
    } catch (err) {
      erroTotais = String(err).slice(0, 120)
    }

    function somarTipo(tipo) {
      const t = { mes: 0, aa: 0, ma: 0, lojas: 0 }
      for (const ce of Object.keys(porEmpresa)) {
        const ehNova = !!novasSet[ce]
        if (tipo === 'nss' && !ehNova) continue
        if (tipo === 'sss' && ehNova) continue
        t.mes += porEmpresa[ce].mes
        t.aa += porEmpresa[ce].aa
        t.ma += porEmpresa[ce].ma
        t.lojas++
      }
      const r2 = (v) => Math.round(v * 100) / 100
      return { mes: r2(t.mes), aa: r2(t.aa), ma: r2(t.ma), lojas: t.lojas }
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      fonte: fonte,
      erro_erp: erroErp || undefined,
      erro_totais: erroTotais || undefined,
      total_lojas: lojas.length,
      nss: lojas.filter(function (l) {
        return l.nova
      }),
      sss: lojas.filter(function (l) {
        return !l.nova
      }),
      totais: {
        todas: somarTipo('todas'),
        nss: somarTipo('nss'),
        sss: somarTipo('sss'),
      },
    })
  },
  $apis.requireAuth(),
)
