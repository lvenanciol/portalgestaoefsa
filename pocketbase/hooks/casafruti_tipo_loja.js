/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CFAT — TIPO DE LOJA (NSS / SSS) — 12/12/2026
// GET /backend/v1/casafruti/tipo-loja
// ============================================================================
//
// PEDIDO DO DONO (item a):
//   "Incluir filtro popover chamado 'tipo loja' à direita do filtro 'período'
//    que deve listar opções 'NSS', 'SSS' e 'TODAS' onde:
//      NSS   = lojas não existentes no ano anterior (TGFPAR.AD_LOJANOVA = 'S')
//      SSS   = lojas existentes no ano anterior (TGFPAR.AD_LOJANOVA = 'N')
//      TODAS = as duas juntas"
//
// CONFIRMADO PELO DONO (12/12/2026):
//   "as 12 lojas da Casafruti são todas SSS e só Conde de Bonfim é NSS"
//
// ---------------------------------------------------------------------------
// O VÍNCULO LOJA ↔ PARCEIRO — DESCOBERTO MEDINDO, NÃO SUPONDO
// ---------------------------------------------------------------------------
// `TSIEMP.CODPARC` NÃO serve: está nulo/0 em TODAS as empresas da base
// Casafruti (medido em 12/12). Quem liga é o NÚMERO DA LOJA no nome:
//
//   CODPARC 1    → "001 - MARIZ E BARROS (TIJUCA)"   AD_LOJANOVA = N
//   CODPARC 3    → "003 - BARRA DA TIJUCA"           N
//   CODPARC 4    → "004 - SIQUEIRA CAMPOS"           N
//   CODPARC 6    → "006 - PRAIA DE ITAPARICA"        N
//   CODPARC 7    → "007 - RECREIO"                   N
//   CODPARC 8    → "008 - RIO 2"                     N
//   CODPARC 9    → "009 - CAMPOS D GOYTACAZES"       N
//   CODPARC 10   → "010 - ARARUAMA"                  N
//   CODPARC 11   → "011 - CD RJ"                     N
//   CODPARC 12   → "012 - ICARAI"                    N
//   CODPARC 13   → "013 - FREGUESIA"                 N
//   CODPARC 4652 → "014 - CONDE DE BONFIM"           S  ← a única NSS
//
// Para as lojas 1..13, `CODEMP = CODPARC`. A loja 14 (Conde de Bonfim, aberta
// depois) tem parceiro próprio, 4652.
//
// A extração do número é feita em JS, não em SQL: `TO_NUMBER` em Oracle falha
// com ORA-01722 quando algum NOMEPARC escapa do padrão. Trago os nomes e
// converto com segurança aqui.
//
// ---------------------------------------------------------------------------
// REGRA DO DONO PARA O FILTRO (12/12/2026)
// ---------------------------------------------------------------------------
//   NSS = NVL(AD_LOJANOVA,'N') = 'S'
//   SSS = NVL(AD_LOJANOVA,'N') <> 'S'    ← nulo conta como EXISTENTE
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/tipo-loja',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || new Date().getFullYear()), 10)
    const mes = parseInt(String(q.mes || new Date().getMonth() + 1), 10)
    const recarregar = String(q.recarregar || '') === '1'

    // ------------------------------------------------------------------
    // LOJAS ENCERRADAS — 26/12/2026
    // ------------------------------------------------------------------
    // O dono informou: "Recreio encerrou operações em 31/03/2026".
    // Loja encerrada NÃO entra na lista de lojas ativas: ela não tem
    // movimento, não tem custo novo e distorcia o filtro NSS/SSS e a régua
    // de lojas. O registro em `casafruti_loja_tipo` é MANTIDO (o histórico
    // até 31/03/2026 continua consultável) — sai apenas da lista ATIVA.
    // Para reabrir: apagar o código daqui.
    // A marca oficial mora em `casafruti_loja_tipo.encerrada` (migração 0440).
    // A lista fixa é só REDE DE SEGURANÇA: se a migração ainda não aplicou ou
    // o campo vier vazio, a 7 continua fora do mesmo jeito.
    const ENCERRADAS_FIXAS = [7]
    let _encerradasDoBanco = null
    const carregarEncerradas = function () {
      if (_encerradasDoBanco) return _encerradasDoBanco
      const s = {}
      try {
        const rs = $app.findRecordsByFilter(
          'casafruti_loja_tipo',
          'encerrada = true',
          'codemp',
          200,
          0,
        )
        for (const r of rs || []) s[Number(r.getInt('codemp'))] = true
      } catch (_) {
        /* campo ainda não existe (migração pendente): fica só a lista fixa */
      }
      _encerradasDoBanco = s
      return s
    }
    const ehEncerrada = function (ce) {
      const n = Number(ce)
      for (let i = 0; i < ENCERRADAS_FIXAS.length; i++) if (ENCERRADAS_FIXAS[i] === n) return true
      return carregarEncerradas()[n] === true
    }

    // ------------------------------------------------------------------
    // 1. CLASSIFICAÇÃO — do espelho local; busca no ERP se vazio/forçado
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
            if (ehEncerrada(r.getInt('codemp'))) continue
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
    let fonte = 'espelho'
    let erroErp = ''

    if (recarregar || lojas.length === 0) {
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
          // sem TO_NUMBER em SQL: trago os nomes e extraio o número em JS
          const sql =
            'SELECT E.CODEMP, E.RAZAOABREV, P.CODPARC, P.NOMEPARC, ' +
            "NVL(P.AD_LOJANOVA,'N') " +
            'FROM TSIEMP E ' +
            'LEFT JOIN TGFPAR P ON REGEXP_LIKE(P.NOMEPARC, ' +
            "'^' || LPAD(TO_CHAR(E.CODEMP),3,'0') || ' - ') " +
            'WHERE E.CODEMP BETWEEN 1 AND 15 ORDER BY E.CODEMP'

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
                if (ehEncerrada(ce)) continue
                const marcaBruta = row[4]
                const marca =
                  marcaBruta === null || marcaBruta === undefined
                    ? 'N'
                    : String(marcaBruta).trim().toUpperCase()
                // REGRA DO DONO: NVL(AD_LOJANOVA,'N') <> 'S' é SSS
                const nova = marca === 'S'
                lojas.push({
                  codemp: ce,
                  loja: String(row[1] || 'Empresa ' + ce).trim(),
                  nova: nova,
                  codparc: Number(row[2]) || 0,
                })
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
    // 2. FATURAMENTO POR LOJA — das métricas locais, no período pedido
    // ------------------------------------------------------------------
    const per = String(ano) + String(mes).padStart(2, '0')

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

    const novasSet = {}
    for (const l of lojas) if (l.nova) novasSet[String(l.codemp)] = true

    function somarTipo(tipo) {
      let mesT = 0
      let aa = 0
      let ma = 0
      let nLojas = 0
      const chaves = Object.keys(porEmpresa)
      for (let i = 0; i < chaves.length; i++) {
        const ce = chaves[i]
        const ehNova = !!novasSet[ce]
        if (tipo === 'nss' && !ehNova) continue
        if (tipo === 'sss' && ehNova) continue
        const v = porEmpresa[ce]
        if (!v.mes && !v.aa && !v.ma) continue
        mesT += v.mes
        aa += v.aa
        ma += v.ma
        nLojas++
      }
      const r2 = function (x) {
        return Math.round(x * 100) / 100
      }
      return { mes: r2(mesT), aa: r2(aa), ma: r2(ma), lojas: nLojas }
    }

    const nssLista = []
    const sssLista = []
    for (const l of lojas) {
      const item = { codemp: l.codemp, loja: l.loja, codparc: l.codparc || 0 }
      if (l.nova) nssLista.push(item)
      else sssLista.push(item)
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      fonte: fonte,
      erro_erp: erroErp || undefined,
      erro_totais: erroTotais || undefined,
      total_lojas: lojas.length,
      nss: nssLista,
      sss: sssLista,
      totais: {
        todas: somarTipo('todas'),
        nss: somarTipo('nss'),
        sss: somarTipo('sss'),
      },
    })
  },
  $apis.requireAuth(),
)
