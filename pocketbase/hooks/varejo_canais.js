/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// COMPOSICAO POR CANAIS — restaurado 07/12/2026 (producao 313b0ec)
// ATACADO=TGFCAB CODEMP=1 · DISTRIBUICAO=TGFCAB CODEMP IN (4,10) sem
// AD_SELECIONADO 1,2 · VAREJO=AD_VENDASPLV com AD_SELECIONADO IN (1,2).
// Logica integralmente preservada; comentarios longos comprimidos.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/varejo/canais',
  (e) => {
    const hdrCron = (function () {
      try {
        const v = e.request.header.get('x-pge-cron-secret')
        if (v) return String(v).trim()
      } catch (_) {}
      try {
        const hs = e.requestInfo().headers || {}
        for (const k in hs) {
          if (String(k).toLowerCase() === 'x-pge-cron-secret') {
            return String(hs[k] || '').trim()
          }
        }
      } catch (_) {}
      return ''
    })()
    const esperadoCron = (() => {
      try {
        return String($secrets.get('PGE_CRON_SECRET') || '').trim()
      } catch (_) {
        return ''
      }
    })()
    const esperadoProxy = (() => {
      try {
        return String($secrets.get('PGE_PROXY_SECRET') || '').trim()
      } catch (_) {
        return ''
      }
    })()
    const viaCron =
      !!hdrCron &&
      ((!!esperadoCron && hdrCron === esperadoCron) ||
        (!!esperadoProxy && hdrCron === esperadoProxy))
    const auth = e.auth
    if (String((e.requestInfo().query || {}).diag || '') === '1') {
      return e.json(200, {
        diag: 'canais',
        hdr_len: hdrCron.length,
        hdr_pref: hdrCron.slice(0, 3),
        cron_len: esperadoCron.length,
        proxy_len: esperadoProxy.length,
        bate_cron: hdrCron === esperadoCron,
        viaCron: viaCron,
        tem_auth: !!auth,
      })
    }
    if (!auth && !viaCron) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const h = new Date()
    const ano = Number(q.ano || h.getUTCFullYear())
    const mes = Number(q.mes || h.getUTCMonth() + 1)
    const metrica = String(q.metrica || 'faturamento') // faturamento | cmv

    const fRede = String(q.rede || '')
    const fGrupo = String(q.tipogrupo || q.bandeira || '')
    const fLoja = String(q.loja || '')
    const fTipoLoja = String(q.tipoloja || '')
    const filtroBandeira =
      fGrupo === 'carone'
        ? " AND P.NOMEPARC LIKE '%-CR -%' "
        : fGrupo === 'sempre_tem'
          ? " AND P.NOMEPARC LIKE '%-ST -%' "
          : fGrupo === 'extrabom'
            ? " AND P.NOMEPARC LIKE '%-EB -%' "
            : fGrupo === 'atacado'
              ? " AND P.NOMEPARC LIKE '%-ATV -%' "
              : ''
    const filtroRede =
      fRede === 'carone'
        ? ' AND PAR.AD_CODCENCUS >= 10106000 '
        : fRede === 'extrabom'
          ? ' AND PAR.AD_CODCENCUS >= 10105000 AND PAR.AD_CODCENCUS < 10106000 '
          : ''
    const filtroLoja = fLoja ? ' AND PAR.CODPARC = ' + Number(fLoja) + ' ' : ''
    const filtroTipoLoja =
      fTipoLoja === 'nova'
        ? " AND NVL(PAR.AD_LOJANOVA,'N') = 'S' "
        : fTipoLoja === 'existente'
          ? " AND NVL(PAR.AD_LOJANOVA,'N') <> 'S' "
          : ''
    const filtroVarejo = filtroRede + filtroBandeira + filtroLoja + filtroTipoLoja
    const filtroVarejoP = filtroVarejo.replace(/PAR\./g, 'P.')
    const temFiltro = !!(fRede || fGrupo || fLoja || fTipoLoja)

    const mm = String(mes).padStart(2, '0')
    const iniMes = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fimMesNum = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
    const proxMesNum = mes === 12 ? 1 : mes + 1
    const proxAnoNum = mes === 12 ? ano + 1 : ano
    const proxMM = String(proxMesNum).padStart(2, '0')
    const fimMes = "TO_DATE('01/" + proxMM + '/' + proxAnoNum + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMM + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 120,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 150) }
      }
    }

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    const v = function (row, i) {
      return row && row[i] !== undefined ? row[i] : undefined
    }

    const campoValor = metrica === 'cmv' ? 'NVL(I.VLRCUS,0)' : 'NVL(C.VLRNOTA,0)'
    const campoValorItem = metrica === 'cmv' ? 'NVL(I.VLRCUS,0)' : 'NVL(I.VLRTOT,0)'
    const cmvIndisponivel = metrica === 'cmv'
    const precisaJoinItem = metrica === 'cmv'

    const sqlEmpresas = function (filtroEmp, filtroRedes, porItem) {
      return (
        'SELECT NVL(SUM(' +
        (porItem ? campoValorItem : campoValor) +
        '),0) VLR, COUNT(DISTINCT C.NUMNOTA) NOTAS ' +
        'FROM SANKHYA.TGFCAB C ' +
        (precisaJoinItem || porItem ? 'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' : '') +
        'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
        'WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "  AND C.STATUSNOTA='L' " +
        "  AND NVL(C.PENDENTE,'N')='N' " +
        '  AND C.CODEMP IN (' +
        filtroEmp +
        ') ' +
        filtroRedes
      )
    }
    const FILTRO_VENDA =
      ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP ' +
      '  WHERE TP.CODTIPOPER=C.CODTIPOPER AND C.DHTIPOPER=TP.DHALTER ' +
      "    AND TP.TIPMOV='V') " +
      ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
      ' AND NVL(C.CODNAT,0) NOT IN (1020201,4020101) '
    const FILTRO_DEVOLUCAO = ''
    const sqlEmpresasAA = function (filtroEmp, filtroRedes) {
      return (
        'SELECT NVL(SUM(' +
        campoValor +
        '),0) VLR, COUNT(DISTINCT C.NUMNOTA) NOTAS ' +
        'FROM SANKHYA.TGFCAB C ' +
        (precisaJoinItem ? 'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' : '') +
        'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
        'WHERE C.DTNEG >= ' +
        iniAA +
        ' AND C.DTNEG < ' +
        fimAA +
        "  AND C.STATUSNOTA='L' " +
        '  AND C.CODEMP IN (' +
        filtroEmp +
        ') ' +
        filtroRedes
      )
    }

    const REDES_FORA = ' AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) '

    const sqlVarejo = function (ini, fim) {
      return (
        'SELECT NVL(SUM(PLV.' +
        (metrica === 'cmv' ? 'VLRTOT_ECO' : 'VLRTOT') +
        '),0) VLR ' +
        'FROM SANKHYA.AD_VENDASPLV PLV ' +
        'INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=PLV.CODPARC ' +
        'WHERE PLV.DTNEG >= ' +
        ini +
        ' AND PLV.DTNEG < ' +
        fim +
        '  AND PAR.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
        '  AND PLV.VLRTOT > 0' +
        filtroVarejo
      )
    }
    const sqlCmvResumo = function (anoRef, mesRef) {
      const ini =
        "TO_DATE('01/" + String(mesRef).padStart(2, '0') + '/' + anoRef + "','DD/MM/YYYY')"
      const proxM = mesRef === 12 ? 1 : mesRef + 1
      const proxA = mesRef === 12 ? anoRef + 1 : anoRef
      const fim = "TO_DATE('01/" + String(proxM).padStart(2, '0') + '/' + proxA + "','DD/MM/YYYY')"
      return (
        'SELECT NVL(SUM(CMV),0) VLR FROM SANKHYA.AD_CMVPROD ' +
        'WHERE DTCMV >= ' +
        ini +
        ' AND DTCMV < ' +
        fim
      )
    }
    const chaveCache =
      'canais_v60_' +
      metrica +
      '_' +
      ano +
      '_' +
      mm +
      (temFiltro
        ? '_' +
          (fRede || '-') +
          '_' +
          (fGrupo || '-') +
          '_' +
          (fLoja || '-') +
          '_' +
          (fTipoLoja || '-')
        : '')
    if (String(q.forcar || '') !== '1') {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
        const ge = rec.getString('gerado_em') || ''
        const idade = ge ? new Date().getTime() - new Date(ge).getTime() : 1e12
        let p = {}
        try {
          p = JSON.parse(rec.getString('payload') || '{}')
        } catch (_) {
          p = {}
        }
        const ehMesCorrente =
          ano === new Date().getUTCFullYear() && mes === new Date().getUTCMonth() + 1
        const ttlCanais = ehMesCorrente ? 6 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
        const cacheTemConteudo =
          p &&
          Array.isArray(p.canais) &&
          p.canais.length > 0 &&
          p.canais.some((x) => x && (Number(x.realizado) || 0) > 0) &&
          p.hierarquia &&
          ((Array.isArray(p.hierarquia.varejo) && p.hierarquia.varejo.length > 0) ||
            (Array.isArray(p.hierarquia.distrib_empresas) &&
              p.hierarquia.distrib_empresas.length > 0))
        if (p && p.schema_canais === 2 && cacheTemConteudo && idade >= 0 && idade < ttlCanais) {
          return e.json(
            200,
            Object.assign({}, p, {
              do_cache: true,
              cache_idade_min: Math.round(idade / 60000),
            }),
          )
        }
      } catch (_) {
        /* sem cache */
      }
    }

    const out = { ok: true, periodo: 'Mês ' + mm + '/' + ano, metrica: metrica, canais: [] }
    const MESES_COL = [
      'JAN',
      'FEV',
      'MAR',
      'ABR',
      'MAI',
      'JUN',
      'JUL',
      'AGO',
      'SET',
      'OUT',
      'NOV',
      'DEZ',
    ]
    const colMes = MESES_COL[mes - 1]
    const metaAtacadoR = rodar(
      'SELECT NVL(MAX(METALOJA' +
        colMes +
        '),0) VLR FROM SANKHYA.AD_ITEMETASATACADO WHERE ANO = ' +
        ano,
    )
    const metaVarejoR = rodar(
      'SELECT NVL(SUM(METAVENDA),0) VLR FROM SANKHYA.EF_VIEW_METAS_LOJAS ' +
        'WHERE CODCENCUS >= 10105000 AND CODCENCUS < 10107000',
    )

    const at = rodar(sqlEmpresas('1', '') + FILTRO_VENDA)
    const atAA = rodar(sqlEmpresasAA('1', '') + FILTRO_VENDA)
    const FILTRO_VENDA_DIST =
      ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP WHERE TP.CODTIPOPER=C.CODTIPOPER ' +
      '  AND C.DHTIPOPER=TP.DHALTER ' +
      "  AND TP.TIPMOV='V') " +
      ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
      ' AND NVL(C.CODNAT,0) <> 4020101 ' +
      ' AND P.AD_SELPARDIR IS NOT NULL ' +
      ' AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
      " AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' "
    const di = rodar(sqlEmpresas('4,10', REDES_FORA, true) + FILTRO_VENDA_DIST)
    const diAA = rodar(sqlEmpresasAA('4,10', REDES_FORA) + FILTRO_VENDA_DIST)
    const va = rodar(sqlVarejo(iniMes, fimMes))
    const vaAA = rodar(sqlVarejo(iniAA, fimAA))
    let vaCmv = null
    let vaCmvAA = null
    if (metrica === 'cmv') {
      const r1 = rodar(sqlCmvResumo(ano, mes))
      const r2 = rodar(sqlCmvResumo(ano - 1, mes))
      vaCmv = n(v((r1.rows || [])[0] || null, 0)) || 0
      vaCmvAA = n(v((r2.rows || [])[0] || null, 0)) || 0
    }

    const primeiraLinha = function (res) {
      const rows = (res && res.rows) || []
      return rows.length ? rows[0] : null
    }
    const devAtR = rodar(
      'SELECT NVL(SUM(C.VLRNOTA),0) VLR FROM SANKHYA.TGFCAB C ' +
        'WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
        '  AND C.CODEMP=1 AND C.CODNAT=1020201',
    )
    const devAtV = n(v(primeiraLinha(devAtR), 0)) || 0
    const metaAtacado = n(v(primeiraLinha(metaAtacadoR), 0)) || 0
    const metaVarejo = n(v(primeiraLinha(metaVarejoR), 0)) || 0
    const sqlQtdCanal = function (filtroEmp, filtroRedes, anoRef, mesRef, usarFiltroVenda) {
      const iniQ =
        "TO_DATE('01/" + String(mesRef).padStart(2, '0') + '/' + anoRef + "','DD/MM/YYYY')"
      const proxQ = mesRef === 12 ? 1 : mesRef + 1
      const anoQ = mesRef === 12 ? anoRef + 1 : anoRef
      const fimQ = "TO_DATE('01/" + String(proxQ).padStart(2, '0') + '/' + anoQ + "','DD/MM/YYYY')"
      return rodar(
        'SELECT NVL(SUM(I.QTDNEG),0) QTD FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'WHERE C.DTNEG >= ' +
          iniQ +
          ' AND C.DTNEG < ' +
          fimQ +
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          '  AND C.CODEMP IN (' +
          filtroEmp +
          ') ' +
          filtroRedes +
          (usarFiltroVenda
            ? ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP WHERE TP.CODTIPOPER=C.CODTIPOPER ' +
              "   AND C.DHTIPOPER=TP.DHALTER AND TP.TIPMOV='V') " +
              ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
              ' AND NVL(C.CODNAT,0) <> 4020101 ' +
              " AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' "
            : ''),
      )
    }
    const qtdVarejoR = rodar(
      'SELECT NVL(SUM(PLV.QTDNEG),0) QTD FROM SANKHYA.AD_VENDASPLV PLV ' +
        'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
        'WHERE PLV.DTNEG >= ' +
        iniMes +
        ' AND PLV.DTNEG < ' +
        fimMes +
        '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
        '  AND PLV.VLRTOT > 0 ' +
        filtroVarejoP.replace(/P\./g, 'P.'),
    )
    const mk = function (nome, cur, aa, cmvCur, cmvAA, meta) {
      let realizado =
        cmvCur !== undefined && cmvCur !== null ? cmvCur : n(v(primeiraLinha(cur), 0)) || 0
      if (nome === 'Atacado') realizado = realizado - devAtV
      const anterior =
        cmvAA !== undefined && cmvAA !== null ? cmvAA : n(v(primeiraLinha(aa), 0)) || 0
      const temMeta = meta !== null && meta !== undefined && meta > 0
      let qtdCanal = 0
      try {
        if (nome === 'Varejo') {
          qtdCanal = n(v(primeiraLinha(qtdVarejoR), 0)) || 0
        } else {
          const rQ = sqlQtdCanal(
            nome === 'Atacado' ? '1' : '4,10',
            nome === 'Atacado' ? '' : REDES_FORA,
            ano,
            mes,
            true,
          )
          qtdCanal = n(v(primeiraLinha(rQ), 0)) || 0
        }
      } catch (eQ) {
        qtdCanal = 0
      }
      let qtdAnteriorCanal = 0
      try {
        if (nome === 'Varejo') {
          const rr = rodar(
            'SELECT NVL(SUM(PLV.QTDNEG),0) QTD FROM SANKHYA.AD_VENDASPLV PLV ' +
              'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
              'WHERE PLV.DTNEG >= ' +
              "TO_DATE('01/" +
              String(mes).padStart(2, '0') +
              '/' +
              (ano - 1) +
              "','DD/MM/YYYY')" +
              ' AND PLV.DTNEG < ' +
              "TO_DATE('01/" +
              String(mes === 12 ? 1 : mes + 1).padStart(2, '0') +
              '/' +
              (mes === 12 ? ano : ano - 1) +
              "','DD/MM/YYYY')" +
              ' AND P.AD_SELECIONADO IN (1,2) ' +
              ' AND P.CODPARC NOT IN (36,37,6959)',
          )
          qtdAnteriorCanal = n(v(primeiraLinha(rr), 0)) || 0
        } else {
          const rQa = sqlQtdCanal(
            nome === 'Atacado' ? '1' : '4,10',
            nome === 'Atacado' ? '' : REDES_FORA,
            ano - 1,
            mes,
            true,
          )
          qtdAnteriorCanal = n(v(primeiraLinha(rQa), 0)) || 0
        }
      } catch (eQa) {
        qtdAnteriorCanal = 0
      }
      return {
        canal: nome,
        qtd_anterior: Number(qtdAnteriorCanal.toFixed(3)),
        meta: temMeta ? Number(meta.toFixed(2)) : null,
        realizado: Number(realizado.toFixed(2)),
        anterior: Number(anterior.toFixed(2)),
        qtd: Number(qtdCanal.toFixed(3)),

        variacao_aa:
          anterior > 0 ? Number((((realizado - anterior) / anterior) * 100).toFixed(2)) : null,
        perc_meta: temMeta ? Number(((realizado / meta) * 100).toFixed(2)) : null,
        meta_fonte: temMeta
          ? nome === 'Atacado'
            ? 'AD_ITEMETASATACADO (meta por vendedor do atacado)'
            : 'EF_VIEW_METAS_LOJAS (meta por loja)'
          : null,
      }
    }

    if (cmvIndisponivel) {
      out.canais = [
        {
          canal: 'Atacado',
          meta: null,
          realizado: null,
          anterior: null,
          variacao_aa: null,
          perc_meta: null,
          sem_fonte: true,
          obs: 'Sem tabela de CMV para as empresas 1/4/10 no Sankhya.',
        },
        {
          canal: 'Distribuição',
          meta: null,
          realizado: null,
          anterior: null,
          variacao_aa: null,
          perc_meta: null,
          sem_fonte: true,
          obs: 'Sem tabela de CMV para as empresas 1/4/10 no Sankhya.',
        },
        mk('Varejo', va, vaAA, vaCmv, vaCmvAA),
      ]
    } else {
      out.canais = [
        mk('Atacado', at, atAA, undefined, undefined, metaAtacado),
        mk('Distribuição', di, diAA),
        mk('Varejo', va, vaAA, undefined, undefined, metaVarejo),
      ]
    }
    const comFonte = out.canais.filter(function (c) {
      return c.realizado !== null && c.realizado !== undefined
    })
    out.total = {
      realizado: Number(
        comFonte
          .reduce(function (a, c) {
            return a + (c.realizado || 0)
          }, 0)
          .toFixed(2),
      ),
      anterior: Number(
        comFonte
          .reduce(function (a, c) {
            return a + (c.anterior || 0)
          }, 0)
          .toFixed(2),
      ),
      canais_com_fonte: comFonte.length,
      canais_totais: out.canais.length,
    }
    if (comFonte.length < out.canais.length) {
      out.obs_total =
        'Total considera apenas os ' +
        comFonte.length +
        ' de ' +
        out.canais.length +
        ' canais com fonte de CMV disponível.'
    }
    out.obs_meta =
      'Meta: Atacado de AD_ITEMETASATACADO (por vendedor) e Varejo de ' +
      'EF_VIEW_METAS_LOJAS (por loja). Distribuição não tem meta em nenhuma ' +
      'tabela do Sankhya — fica vazia em vez de estimada.'

    const falhas = []
    {
      const hv = rodar(
        "SELECT CASE WHEN PLV.CODCENCUS >= 10106000 THEN 'Carone' ELSE 'Coutinho' END REDE, " +
          " CASE WHEN P.NOMEPARC LIKE '%-ST -%' THEN 'Sempre Tem' " +
          "      WHEN P.NOMEPARC LIKE '%-EB -%' THEN 'Extrabom' " +
          "      WHEN P.NOMEPARC LIKE '%-ATV -%' THEN 'Atacado Vem' " +
          "      ELSE 'Carone' END BANDEIRA, " +
          ' PLV.CODPARC, P.NOMEPARC, ROUND(SUM(PLV.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(PLV.QTDNEG),3) QTD ' +
          'FROM SANKHYA.AD_VENDASPLV PLV ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
          'WHERE PLV.DTNEG >= ' +
          iniMes +
          ' AND PLV.DTNEG < ' +
          fimMes +
          '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
          '  AND PLV.VLRTOT > 0 ' +
          filtroVarejoP +
          "GROUP BY CASE WHEN PLV.CODCENCUS >= 10106000 THEN 'Carone' ELSE 'Coutinho' END, " +
          " CASE WHEN P.NOMEPARC LIKE '%-ST -%' THEN 'Sempre Tem' " +
          "      WHEN P.NOMEPARC LIKE '%-EB -%' THEN 'Extrabom' " +
          "      WHEN P.NOMEPARC LIKE '%-ATV -%' THEN 'Atacado Vem' " +
          "      ELSE 'Carone' END, PLV.CODPARC, P.NOMEPARC",
      )
      const hm = rodar(
        'SELECT CODPARC, NVL(SUM(METAVENDA),0) META FROM SANKHYA.EF_VIEW_METAS_LOJAS ' +
          'WHERE CODCENCUS >= 10105000 AND CODCENCUS < 10107000' +
          (fLoja ? ' AND CODPARC = ' + Number(fLoja) : '') +
          ' GROUP BY CODPARC',
      )
      const metaPorLoja = {}
      for (const r of hm.rows || []) {
        metaPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
      }
      const iniMesAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
      const fimMesAA =
        "TO_DATE('01/" +
        String(proxMesNum).padStart(2, '0') +
        '/' +
        proxAnoNum * 0 +
        ano +
        "','DD/MM/YYYY')"
      const fimMesAAok =
        "TO_DATE('01/" +
        String(proxMesNum).padStart(2, '0') +
        '/' +
        (mes === 12 ? ano : ano) +
        "','DD/MM/YYYY')"
      const hvAA = rodar(
        'SELECT PLV.CODPARC, ROUND(SUM(PLV.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(PLV.QTDNEG),3) QTD ' +
          'FROM SANKHYA.AD_VENDASPLV PLV ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
          'WHERE PLV.DTNEG >= ' +
          iniMesAA +
          ' AND PLV.DTNEG < ' +
          "TO_DATE('01/" +
          String(proxMesNum).padStart(2, '0') +
          '/' +
          (mes === 12 ? ano : ano - 1) +
          "','DD/MM/YYYY')" +
          '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
          '  AND PLV.VLRTOT > 0 ' +
          filtroVarejoP +
          'GROUP BY PLV.CODPARC',
      )
      const cuponsPorLoja = {}
      const cuponsAntPorLoja = {}
      const ck = rodar(
        'SELECT CODPARC, ' +
          " SUM(CASE WHEN TO_CHAR(DTTKT,'MM')='" +
          mm +
          "' AND TO_CHAR(DTTKT,'YYYY')='" +
          ano +
          "' THEN NVL(QTDTICKET,0) ELSE 0 END) C_ATUAL, " +
          " SUM(CASE WHEN TO_CHAR(DTTKT,'MM')='" +
          mm +
          "' AND TO_CHAR(DTTKT,'YYYY')='" +
          (ano - 1) +
          "' THEN NVL(QTDTICKET,0) ELSE 0 END) C_ANT " +
          'FROM SANKHYA.AD_TKTMEDLOJA ' +
          "WHERE TO_CHAR(DTTKT,'MM')='" +
          mm +
          "' AND TO_CHAR(DTTKT,'YYYY') IN ('" +
          ano +
          "','" +
          (ano - 1) +
          "') " +
          'GROUP BY CODPARC',
      )
      for (const r of ck.rows || []) {
        cuponsPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
        cuponsAntPorLoja[String(n(v(r, 0)))] = n(v(r, 2)) || 0
      }
      const cmvPorLoja = {}
      const cmvVendaPorLoja = {}
      const cmvAntPorLoja = {}
      const cmvVendaAntPorLoja = {}
      const crc = rodar(
        'SELECT P.CODPARC, R.CMVACUM, R.VLRVENDABRUTA, R.ANO ' +
          'FROM SANKHYA.AD_RESUMOLOJAS R ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=R.CODPARC ' +
          'WHERE R.ANO IN (' +
          ano +
          ',' +
          (ano - 1) +
          ')' +
          '  AND P.AD_SELECIONADO IN (1,2) AND P.CODPARC NOT IN (36,37,6959)',
      )
      for (const r of crc.rows || []) {
        const cp = String(n(v(r, 0)))
        const cmv = n(v(r, 1)) || 0
        const vnd = n(v(r, 2)) || 0
        if (String(n(v(r, 3))) === String(ano)) {
          cmvPorLoja[cp] = (cmvPorLoja[cp] || 0) + cmv
          cmvVendaPorLoja[cp] = (cmvVendaPorLoja[cp] || 0) + vnd
        } else {
          cmvAntPorLoja[cp] = (cmvAntPorLoja[cp] || 0) + cmv
          cmvVendaAntPorLoja[cp] = (cmvVendaAntPorLoja[cp] || 0) + vnd
        }
      }
      const anteriorPorLoja = {}
      const qtdAnteriorPorLoja = {}
      for (const r of hvAA.rows || []) {
        anteriorPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
        qtdAnteriorPorLoja[String(n(v(r, 0)))] = n(v(r, 2)) || 0
      }
      void fimMesAA
      void fimMesAAok
      const varejo = []
      for (const r of hv.rows || []) {
        varejo.push({
          rede: v(r, 0) || 'Outros',
          bandeira: v(r, 1) || 'Outros',
          codparc: n(v(r, 2)),
          loja: v(r, 3) || String(v(r, 2)),
          valor: n(v(r, 4)) || 0,
          qtd: n(v(r, 5)) || 0,
          cupons: n(v(r, 6)) || 0,
          cmv_valor: n(v(r, 7)) || 0,
        })
      }
      const hd = rodar(
        'SELECT NVL(P.AD_SELPARDIR,9) COD_REDE, ' +
          ' NVL((SELECT C2.SELECAO FROM SANKHYA.AD_CABSELPARDIR C2 ' +
          '      WHERE C2.CODIGO=P.AD_SELPARDIR), ' +
          "      'SEM REDE') NOME_REDE, " +
          ' P.CODPARC, P.NOMEPARC LOJA, ' +
          ' ROUND(SUM(I.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(I.QTDNEG),3) QTD, ' +
          ' COUNT(DISTINCT C.NUMNOTA) CUPONS, ' +
          ' CAST(NULL AS NUMBER) CMV ' +
          'FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'WHERE C.DTNEG >= ' +
          iniMes +
          ' AND C.DTNEG < ' +
          fimMes +
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          '  AND C.CODEMP IN (4,10) ' +
          '  AND P.AD_SELPARDIR IS NOT NULL ' +
          "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' " +
          '  AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
          '  AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP2 WHERE TP2.CODTIPOPER=C.CODTIPOPER ' +
          "   AND C.DHTIPOPER=TP2.DHALTER AND TP2.TIPMOV='V') " +
          '  AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
          '  AND NVL(C.CODNAT,0) <> 4020101 ' +
          'GROUP BY NVL(P.AD_SELPARDIR,9), P.AD_SELPARDIR, P.CODPARC, P.NOMEPARC',
      )
      const distrib = []
      for (const r of hd.rows || []) {
        distrib.push({
          emp: n(v(r, 0)),
          rede: v(r, 1) || 'SEM REDE',
          bandeira: v(r, 1) || 'SEM REDE',
          codparc: n(v(r, 2)),
          loja: v(r, 3) || String(v(r, 2)),
          valor: n(v(r, 4)) || 0,
          qtd: n(v(r, 5)) || 0,
          cupons: n(v(r, 6)) || 0,
          cmv_valor: n(v(r, 7)) > 0 ? n(v(r, 7)) : null,
        })
      }
      if (hd.erro) falhas.push('hierarquia_distribuicao: ' + hd.erro)
      const agrega = function (itens, campo, nivel) {
        const mapa = {}
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i]
          const k = String(it[campo])
          if (!mapa[k]) {
            mapa[k] = {
              nivel: nivel,
              nome: k,
              realizado: 0,
              anterior: 0,
              meta: 0,
              temMeta: false,
              qtd: 0,
              qtd_anterior: 0,
              itens: 0,
              cupons: 0,
              cupons_anterior: 0,
              cmv_valor: 0,
              cmv_valor_anterior: 0,
              quebra_valor: 0,
              quebra_valor_anterior: 0,
              lojas: 0,
            }
          }
          mapa[k].realizado += Number(it.realizado || it.valor || 0)
          mapa[k].anterior += Number(it.anterior || 0)
          mapa[k].qtd += Number(it.qtd || 0)
          mapa[k].qtd_anterior += Number(it.qtd_anterior || 0)
          mapa[k].cupons += Number(it.cupons || 0)
          mapa[k].cupons_anterior += Number(it.cupons_anterior || 0)
          mapa[k].cmv_valor += Number(it.cmv_valor || 0)
          mapa[k].cmv_valor_anterior += Number(it.cmv_valor_anterior || 0)
          mapa[k].quebra_valor += Number(it.quebra_valor || 0)
          mapa[k].quebra_valor_anterior += Number(it.quebra_valor_anterior || 0)
          mapa[k].lojas += Number(it.lojas || 0)
          const mv = it.meta !== null && it.meta !== undefined ? Number(it.meta) : null
          if (mv !== null) {
            mapa[k].meta += mv
            mapa[k].temMeta = true
          }
          mapa[k].itens += 1
        }
        const arr = []
        for (const k in mapa) {
          const g = mapa[k]
          arr.push({
            nivel: g.nivel,
            nome: g.nome,
            realizado: Number(g.realizado.toFixed(2)),
            anterior: Number(g.anterior.toFixed(2)),
            variacao_aa:
              g.anterior > 0
                ? Number((((g.realizado - g.anterior) / g.anterior) * 100).toFixed(2))
                : null,
            qtd: Number(g.qtd.toFixed(3)),
            qtd_anterior: Number(g.qtd_anterior.toFixed(3)),
            cupons: g.cupons,
            cupons_anterior: g.cupons_anterior,
            cmv_valor: g.cmv_valor > 0 ? Number(g.cmv_valor.toFixed(2)) : null,
            cmv_valor_anterior:
              g.cmv_valor_anterior > 0 ? Number(g.cmv_valor_anterior.toFixed(2)) : null,
            cmv_pct:
              g.cmv_valor > 0 && g.realizado > 0
                ? Number(((g.cmv_valor / g.realizado) * 100).toFixed(2))
                : null,
            cmv_pct_anterior:
              g.cmv_valor_anterior > 0 && g.anterior > 0
                ? Number(((g.cmv_valor_anterior / g.anterior) * 100).toFixed(2))
                : null,
            quebra_valor: Number(g.quebra_valor.toFixed(2)),
            quebra_valor_anterior: Number(g.quebra_valor_anterior.toFixed(2)),
            lojas: g.itens,
            preco_medio: g.qtd > 0 ? Number((g.realizado / g.qtd).toFixed(2)) : null,
            preco_medio_anterior:
              g.qtd_anterior > 0 ? Number((g.anterior / g.qtd_anterior).toFixed(2)) : null,
            ticket_medio: g.cupons > 0 ? Number((g.realizado / g.cupons).toFixed(2)) : null,
            ticket_medio_anterior:
              g.cupons_anterior > 0 ? Number((g.anterior / g.cupons_anterior).toFixed(2)) : null,
            variacao_qtd_aa:
              g.qtd_anterior > 0
                ? Number((((g.qtd - g.qtd_anterior) / g.qtd_anterior) * 100).toFixed(2))
                : null,
            variacao_preco_aa:
              g.qtd > 0 && g.qtd_anterior > 0
                ? Number(
                    (
                      ((g.realizado / g.qtd - g.anterior / g.qtd_anterior) /
                        (g.anterior / g.qtd_anterior)) *
                      100
                    ).toFixed(2),
                  )
                : null,
            variacao_cupons_aa:
              g.cupons_anterior > 0
                ? Number((((g.cupons - g.cupons_anterior) / g.cupons_anterior) * 100).toFixed(2))
                : null,
            variacao_ticket_aa:
              g.cupons > 0 && g.cupons_anterior > 0
                ? Number(
                    (
                      ((g.realizado / g.cupons - g.anterior / g.cupons_anterior) /
                        (g.anterior / g.cupons_anterior)) *
                      100
                    ).toFixed(2),
                  )
                : null,
            meta: g.temMeta ? Number(g.meta.toFixed(2)) : null,
            perc_meta:
              g.temMeta && g.meta > 0 ? Number(((g.realizado / g.meta) * 100).toFixed(2)) : null,
            itens: g.itens,
          })
        }
        arr.sort(function (a, b) {
          return b.realizado - a.realizado
        })
        return arr
      }

      for (let i = 0; i < varejo.length; i++) {
        const m = metaPorLoja[String(varejo[i].codparc)]
        varejo[i].realizado = Number(varejo[i].valor || 0)
        varejo[i].meta = m !== undefined ? m : null
        varejo[i].anterior = Number(anteriorPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].qtd_anterior = Number(qtdAnteriorPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].perc_meta =
          varejo[i].meta && varejo[i].meta > 0
            ? Number(((varejo[i].realizado / varejo[i].meta) * 100).toFixed(2))
            : null
        varejo[i].variacao_aa =
          varejo[i].anterior > 0
            ? Number(
                (((varejo[i].realizado - varejo[i].anterior) / varejo[i].anterior) * 100).toFixed(
                  2,
                ),
              )
            : null
        varejo[i].lojas = 1
        varejo[i].cupons = Number(cuponsPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].cupons_anterior = Number(cuponsAntPorLoja[String(varejo[i].codparc)] || 0)
        const cmvL = Number(cmvPorLoja[String(varejo[i].codparc)] || 0)
        const vndL = Number(cmvVendaPorLoja[String(varejo[i].codparc)] || 0)
        const cmvLAnt = Number(cmvAntPorLoja[String(varejo[i].codparc)] || 0)
        const vndLAnt = Number(cmvVendaAntPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].cmv_valor = cmvL > 0 ? cmvL : null
        varejo[i].cmv_valor_anterior = cmvLAnt > 0 ? cmvLAnt : null
        varejo[i].cmv_pct = cmvL > 0 && vndL > 0 ? Number(((cmvL / vndL) * 100).toFixed(2)) : null
        varejo[i].cmv_pct_anterior =
          cmvLAnt > 0 && vndLAnt > 0 ? Number(((cmvLAnt / vndLAnt) * 100).toFixed(2)) : null
        const vLoja = Number(varejo[i].valor || 0)
        const vLojaAnt = Number(varejo[i].anterior || 0)
        varejo[i].preco_medio =
          varejo[i].qtd > 0 ? Number((vLoja / varejo[i].qtd).toFixed(2)) : null
        varejo[i].preco_medio_anterior =
          varejo[i].qtd_anterior > 0 ? Number((vLojaAnt / varejo[i].qtd_anterior).toFixed(2)) : null
        varejo[i].ticket_medio =
          varejo[i].cupons > 0 ? Number((vLoja / varejo[i].cupons).toFixed(2)) : null
        varejo[i].ticket_medio_anterior =
          varejo[i].cupons_anterior > 0
            ? Number((vLojaAnt / varejo[i].cupons_anterior).toFixed(2))
            : null
      }
      const hdAA = rodar(
        'SELECT NVL(P.AD_SELPARDIR,9) COD_REDE, P.CODPARC, ' +
          ' ROUND(SUM(I.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(I.QTDNEG),3) QTD, ' +
          ' COUNT(DISTINCT C.NUMNOTA) CUPONS, ' +
          ' CAST(NULL AS NUMBER) CMV ' +
          'FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'JOIN SANKHYA.TGFTOP TP ON TP.CODTIPOPER=C.CODTIPOPER ' +
          '  AND C.DHTIPOPER=TP.DHALTER ' +
          'WHERE C.DTNEG >= ' +
          "TO_DATE('01/" +
          mm +
          '/' +
          (ano - 1) +
          "','DD/MM/YYYY')" +
          ' AND C.DTNEG < ' +
          "TO_DATE('01/" +
          String(proxMesNum).padStart(2, '0') +
          '/' +
          (mes === 12 ? ano : ano - 1) +
          "','DD/MM/YYYY')" +
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          '  AND C.CODEMP IN (4,10) ' +
          "  AND TP.TIPMOV='V' " +
          '  AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
          '  AND NVL(C.CODNAT,0) <> 4020101 ' +
          '  AND P.AD_SELPARDIR IS NOT NULL ' +
          '  AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
          "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' " +
          'GROUP BY NVL(P.AD_SELPARDIR,9), P.CODPARC',
      )
      const anteriorPorParceiro = {}
      const anteriorPorRede = {}
      const qtdAnteriorPorParceiro = {}
      const cuponsAnteriorPorParceiro = {}
      const cmvAnteriorPorParceiro = {}
      const cmvPorParceiro = {}
      const cmvAntPorParceiro = {}
      const cmvPorRede = {}
      const cmvAntPorRede = {}
      const venAntPorRede = {}
      const venPorRede = {}
      const codRedePorNome = {}
      try {
        const sqlCmvRede = function (dIni, dFim) {
          return (
            'WITH BASE_MOV AS (' +
            ' SELECT PAR.AD_SELPARDIR CODREDE, ITE.CODPROD, ITE.CODEMP, ITE.CONTROLE,' +
            '  NVL(CAB.DTENTSAI, CAB.DTNEG) DTCUSTO, ITE.QTDNEG,' +
            '  ((ITE.VLRUNIT*ITE.QTDNEG)-NVL(ITE.VLRDESC,0)-NVL(ITE.VLRREPRED,0)) VLR_LIQ_ITEM' +
            ' FROM SANKHYA.TGFITE ITE' +
            ' INNER JOIN SANKHYA.TGFCAB CAB ON CAB.NUNOTA=ITE.NUNOTA' +
            ' INNER JOIN SANKHYA.TGFTOP TOP ON TOP.CODTIPOPER=CAB.CODTIPOPER' +
            '   AND TOP.DHALTER=CAB.DHTIPOPER' +
            ' INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=CAB.CODPARC' +
            " WHERE CAB.TIPMOV='V' AND TOP.GOLSINAL=-1 AND TOP.ATUALFIN=1" +
            '  AND CAB.CODTIPOPER NOT IN (1560)' +
            '  AND CAB.DTNEG >= ' +
            dIni +
            ' AND CAB.DTNEG < ' +
            dFim +
            "  AND CAB.STATUSNOTA='L'" +
            '  AND CAB.CODEMP IN (4,10)' +
            '  AND NVL(PAR.AD_SELPARDIR,0) IN (4,6,7,8,9,18)' +
            '), AGR AS (' +
            ' SELECT CODREDE, CODPROD, CODEMP, CONTROLE, DTCUSTO,' +
            '  SUM(QTDNEG) QTD_TOTAL, SUM(VLR_LIQ_ITEM) VENDA_TOTAL' +
            ' FROM BASE_MOV GROUP BY CODREDE, CODPROD, CODEMP, CONTROLE, DTCUSTO' +
            '), CG AS (' +
            ' SELECT CODREDE, QTD_TOTAL, VENDA_TOTAL,' +
            '  (EF_GET_CUSTO_MEDIO_GER(CODPROD, DTCUSTO, CODEMP, CONTROLE)*QTD_TOTAL) CUSTO_TOTAL' +
            ' FROM AGR' +
            ')' +
            ' SELECT CODREDE, ROUND(SUM(CUSTO_TOTAL),2) CUSTO, ROUND(SUM(VENDA_TOTAL),2) VENDA' +
            ' FROM CG GROUP BY CODREDE'
          )
        }
        const rcAt = rodar(sqlCmvRede(iniMes, fimMes))
        for (const r of rcAt.rows || []) {
          cmvPorRede[String(n(v(r, 0)))] = n(v(r, 1)) || 0
          venPorRede[String(n(v(r, 0)))] = n(v(r, 2)) || 0
        }
        const rcAtAA = rodar(sqlCmvRede(iniAA, fimAA))
        for (const r of rcAtAA.rows || []) {
          const kR = String(n(v(r, 0)))
          cmvAntPorRede[kR] = n(v(r, 1)) || 0
          venAntPorRede[kR] = n(v(r, 2)) || 0
        }
        try {
          console.log(
            '[6a] aa: erro=' +
              (rcAtAA.erro || 'nao') +
              ' linhas=' +
              (rcAtAA.rows || []).length +
              ' chaves=' +
              Object.keys(venAntPorRede).join(','),
          )
        } catch (_l) {}
        const sqlCmvCliente = function (dIni, dFim) {
          return (
            'WITH BASE_MOV AS (' +
            ' SELECT CAB.CODPARC, PAR.AD_SELPARDIR CODREDE, ITE.CODPROD, ITE.CODEMP,' +
            '  ITE.CONTROLE, NVL(CAB.DTENTSAI, CAB.DTNEG) DTCUSTO, ITE.QTDNEG,' +
            '  ((ITE.VLRUNIT*ITE.QTDNEG)-NVL(ITE.VLRDESC,0)-NVL(ITE.VLRREPRED,0)) VLR_LIQ_ITEM' +
            '  FROM SANKHYA.TGFCAB CAB' +
            '  INNER JOIN SANKHYA.TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA' +
            '  INNER JOIN SANKHYA.TGFTOP TOP ON TOP.CODTIPOPER=CAB.CODTIPOPER' +
            '    AND TOP.DHALTER=CAB.DHTIPOPER' +
            '  INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=CAB.CODPARC' +
            "  WHERE CAB.TIPMOV='V' AND TOP.GOLSINAL=-1 AND TOP.ATUALFIN=1" +
            '   AND CAB.CODTIPOPER NOT IN (1560)' +
            '   AND CAB.DTNEG >= ' +
            dIni +
            '   AND CAB.DTNEG < ' +
            dFim +
            "   AND CAB.STATUSNOTA='L'" +
            '   AND CAB.CODEMP IN (4,10)' +
            '   AND NVL(PAR.AD_SELPARDIR,0) IN (4,6,7,8,9,18)' +
            '), AGR AS (' +
            ' SELECT CODPARC, CODPROD, CODEMP, CONTROLE, DTCUSTO,' +
            '  SUM(QTDNEG) QTD_TOTAL, SUM(VLR_LIQ_ITEM) VENDA_TOTAL' +
            ' FROM BASE_MOV GROUP BY CODPARC, CODPROD, CODEMP, CONTROLE, DTCUSTO' +
            '), CG AS (' +
            ' SELECT CODPARC, QTD_TOTAL, VENDA_TOTAL,' +
            '  (EF_GET_CUSTO_MEDIO_GER(CODPROD, DTCUSTO, CODEMP, CONTROLE)*QTD_TOTAL) CUSTO_TOTAL' +
            ' FROM AGR' +
            ')' +
            ' SELECT CODPARC, ROUND(SUM(CUSTO_TOTAL),2) CUSTO, ROUND(SUM(VENDA_TOTAL),2) VENDA' +
            ' FROM CG GROUP BY CODPARC'
          )
        }
        const rcCli = rodar(sqlCmvCliente(iniMes, fimMes))
        for (const r of rcCli.rows || []) {
          cmvPorParceiro[String(n(v(r, 0)))] = {
            custo: n(v(r, 1)) || 0,
            venda: n(v(r, 2)) || 0,
          }
        }
        const rcCliAA = rodar(sqlCmvCliente(iniAA, fimAA))
        for (const r of rcCliAA.rows || []) {
          cmvAntPorParceiro[String(n(v(r, 0)))] = {
            custo: n(v(r, 1)) || 0,
            venda: n(v(r, 2)) || 0,
          }
        }
        try {
          console.log(
            '[6a] cliente: linhas=' +
              (rcCli.rows || []).length +
              ' aa=' +
              (rcCliAA.rows || []).length +
              ' erro=' +
              (rcCli.erro || 'nao'),
          )
        } catch (_l) {}
      } catch (eCmvP) {
        falhas.cmv_distrib = String(eCmvP).slice(0, 120)
      }
      for (const r of hdAA.rows || []) {
        const kRede = String(n(v(r, 0)))
        anteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 2)) || 0
        anteriorPorRede[kRede] = (anteriorPorRede[kRede] || 0) + (n(v(r, 2)) || 0)
        qtdAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 3)) || 0
        cuponsAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 4)) || 0
        cmvAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 5)) || 0
      }
      const nomeRedeDoCod = {}
      for (const r of hd.rows || []) {
        const kRede = String(n(v(r, 0)))
        const nm = v(r, 1)
        if (nm && !nomeRedeDoCod[kRede]) nomeRedeDoCod[kRede] = nm
      }
      const anteriorPorNomeRede = {}
      for (const cod of Object.keys(anteriorPorRede)) {
        const nm = nomeRedeDoCod[cod]
        if (nm) anteriorPorNomeRede[nm] = anteriorPorRede[cod]
      }
      for (let i = 0; i < distrib.length; i++) {
        distrib[i].realizado = Number(distrib[i].valor || 0)
        distrib[i].lojas = 1
        distrib[i].meta = null
        distrib[i].anterior = Number(
          anteriorPorParceiro[String(distrib[i].emp) + '|' + String(distrib[i].codparc)] || 0,
        )
        distrib[i].lojas_anterior = distrib[i].anterior > 0 ? 1 : 0
        distrib[i].qtd_anterior = Number(
          qtdAnteriorPorParceiro[String(distrib[i].emp) + '|' + String(distrib[i].codparc)] || 0,
        )
        const chaveLoja = String(distrib[i].emp) + '|' + String(distrib[i].codparc)
        distrib[i].cupons_anterior = Number(cuponsAnteriorPorParceiro[chaveLoja] || 0)
        distrib[i].cmv_valor_anterior = Number(cmvAnteriorPorParceiro[chaveLoja] || 0) || null
        const vLoja = Number(distrib[i].realizado || distrib[i].valor || 0)
        const vLojaAnt = Number(distrib[i].anterior || 0)
        const qLoja = Number(distrib[i].qtd || 0)
        const qLojaAnt = Number(distrib[i].qtd_anterior || 0)
        const cLoja = Number(distrib[i].cupons || 0)
        const cLojaAnt = Number(distrib[i].cupons_anterior || 0)
        distrib[i].preco_medio = qLoja > 0 ? Number((vLoja / qLoja).toFixed(2)) : null
        distrib[i].preco_medio_anterior =
          qLojaAnt > 0 ? Number((vLojaAnt / qLojaAnt).toFixed(2)) : null
        distrib[i].ticket_medio = cLoja > 0 ? Number((vLoja / cLoja).toFixed(2)) : null
        distrib[i].ticket_medio_anterior =
          cLojaAnt > 0 ? Number((vLojaAnt / cLojaAnt).toFixed(2)) : null
        distrib[i].variacao_qtd_aa =
          qLojaAnt > 0 ? Number((((qLoja - qLojaAnt) / qLojaAnt) * 100).toFixed(2)) : null
        distrib[i].variacao_preco_aa =
          distrib[i].preco_medio_anterior > 0
            ? Number(
                (
                  ((distrib[i].preco_medio - distrib[i].preco_medio_anterior) /
                    distrib[i].preco_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        distrib[i].variacao_cupons_aa =
          cLojaAnt > 0 ? Number((((cLoja - cLojaAnt) / cLojaAnt) * 100).toFixed(2)) : null
        distrib[i].variacao_ticket_aa =
          distrib[i].ticket_medio_anterior > 0
            ? Number(
                (
                  ((distrib[i].ticket_medio - distrib[i].ticket_medio_anterior) /
                    distrib[i].ticket_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        const codRedeLoja = String(distrib[i].emp)
        const cmvRede = Number(cmvPorRede[codRedeLoja] || 0)
        const cmvRedeAnt = Number(cmvAntPorRede[codRedeLoja] || 0)
        const vendaRede = Number(venPorRede[codRedeLoja] || 0)
        const vendaRedeAnt = 0
        const vendaLoja = Number(distrib[i].realizado || distrib[i].valor || 0)
        const vendaLojaAnt = Number(distrib[i].anterior || 0)

        const cmvCli = cmvPorParceiro[String(distrib[i].codparc || '')]
        if (cmvCli && cmvCli.custo > 0 && cmvCli.venda > 0) {
          distrib[i].cmv_valor = Number(cmvCli.custo.toFixed(2))
          distrib[i].cmv_rateado = false
        } else if (cmvRede > 0 && vendaRede > 0 && vendaLoja > 0) {
          distrib[i].cmv_valor = Number(((cmvRede * vendaLoja) / vendaRede).toFixed(2))
          distrib[i].cmv_rateado = true
        }
        if (distrib[i].cmv_valor > 0 && vendaLoja > 0) {
          distrib[i].cmv_pct = Number(((distrib[i].cmv_valor / vendaLoja) * 100).toFixed(2))
        } else if (cmvRede > 0 && vendaRede > 0) {
          distrib[i].cmv_pct = Number(((cmvRede / vendaRede) * 100).toFixed(2))
        } else {
          distrib[i].cmv_pct = null
        }

        const chaveRedeAA = (function () {
          const bruto = String(distrib[i].emp || '').trim()
          const numero = Number(bruto)
          return isFinite(numero) && numero > 0 ? String(Math.trunc(numero)) : bruto
        })()
        const cliAA = cmvAntPorParceiro[String(distrib[i].codparc || '')]
        const cmvRedeAA = Number(cmvAntPorRede[chaveRedeAA] || 0)
        const vendaRedeAA = Number(venAntPorRede[chaveRedeAA] || 0)
        if (cliAA && cliAA.custo > 0 && cliAA.venda > 0) {
          const pctCli = Number(((cliAA.custo / cliAA.venda) * 100).toFixed(2))
          distrib[i].cmv_pct_anterior =
            isFinite(pctCli) && pctCli > 0 && pctCli <= 100 ? pctCli : null
        } else if (cmvRedeAA > 0 && vendaRedeAA > 0) {
          const pctAA = Number(((cmvRedeAA / vendaRedeAA) * 100).toFixed(2))
          distrib[i].cmv_pct_anterior = isFinite(pctAA) && pctAA > 0 && pctAA <= 100 ? pctAA : null
        } else {
          distrib[i].cmv_pct_anterior = null
          distrib[i].cmv_valor_anterior = null
        }

        distrib[i].variacao_cmv_aa =
          distrib[i].cmv_pct !== null &&
          distrib[i].cmv_pct_anterior !== null &&
          distrib[i].cmv_pct_anterior > 0
            ? Number((distrib[i].cmv_pct - distrib[i].cmv_pct_anterior).toFixed(2))
            : null
        distrib[i].variacao_aa =
          distrib[i].anterior > 0
            ? Number(
                (
                  ((distrib[i].realizado - distrib[i].anterior) / distrib[i].anterior) *
                  100
                ).toFixed(2),
              )
            : null
      }

      out.hierarquia = {
        varejo: varejo,
        distribuicao: distrib,
        varejo_bandeiras: agrega(varejo, 'bandeira', 'bandeira'),
        distrib_empresas: agrega(distrib, 'rede', 'rede').map(function (e) {
          const ant = anteriorPorNomeRede[e.nome]
          if (ant !== undefined && ant > 0) {
            e.anterior = Number(ant.toFixed(2))
            e.variacao_aa = Number((((e.realizado - ant) / ant) * 100).toFixed(2))
          } else {
            e.anterior = 0
            e.variacao_aa = null
          }
          e.meta = null
          e.perc_meta = null
          const codR = String((distrib.find((x) => x.rede === e.nome) || {}).emp || '')
          e.cod_rede = codR ? Number(codR) : null
          const cR = Number(cmvPorRede[codR] || 0)
          const cRAnt = Number(cmvAntPorRede[codR] || 0)
          e.cmv_valor = cR > 0 ? Number(cR.toFixed(2)) : null
          e.cmv_valor_anterior = cRAnt > 0 ? Number(cRAnt.toFixed(2)) : null
          e.cmv_pct =
            cR > 0 && e.realizado > 0 ? Number(((cR / e.realizado) * 100).toFixed(2)) : null
          e.cmv_pct_anterior =
            cRAnt > 0 && e.anterior > 0 ? Number(((cRAnt / e.anterior) * 100).toFixed(2)) : null
          e.variacao_cmv_aa =
            e.cmv_pct > 0 && e.cmv_pct_anterior > 0
              ? Number((e.cmv_pct - e.cmv_pct_anterior).toFixed(2))
              : null
          return e
        }),
      }

      for (let i = 0; i < (out.canais || []).length; i++) {
        const c = out.canais[i]
        const ehVar = c.canal === 'Varejo'
        const src = ehVar ? out.hierarquia.varejo || [] : out.hierarquia.distribuicao || []
        const somaCampo = function (campo) {
          let s = 0
          for (const l of src) s += Number(l[campo] || 0)
          return s
        }
        let cuponsC = 0
        let cuponsAntC = 0
        if (ehVar) {
          cuponsC = somaCampo('cupons')
          cuponsAntC = somaCampo('cupons_anterior')
        } else {
          const rAtual = c.canal === 'Atacado' ? at : di
          const rAnt = c.canal === 'Atacado' ? atAA : diAA
          cuponsC = n(v(primeiraLinha(rAtual), 1)) || 0
          cuponsAntC = n(v(primeiraLinha(rAnt), 1)) || 0
        }
        let cmvC = somaCampo('cmv_valor')
        let cmvAntC = somaCampo('cmv_valor_anterior')
        let vendaRentAtual = 0
        let vendaRentAnt = 0
        if (c.canal === 'Atacado') {
          try {
            const rCmv = rodar(
              'SELECT ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniMes +
                ' AND CX.DTNEG < ' +
                fimMes +
                ' THEN R.CUSTOGERENCIAL ELSE 0 END),2) ATUAL, ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimAA +
                ' THEN R.CUSTOGERENCIAL ELSE 0 END),2) ANTERIOR ' +
                'FROM SANKHYA.AD_RENTABILIDADE R ' +
                'JOIN SANKHYA.TGFCAB CX ON CX.NUNOTA=R.NUNOTA ' +
                'WHERE CX.CODEMP=1 AND CX.STATUSNOTA=' +
                "'L' AND CX.DTNEG >= " +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimMes,
            )
            const lC = primeiraLinha(rCmv)
            const vC = n(v(lC, 0)) || 0
            const vCa = n(v(lC, 1)) || 0
            if (vC > 0) cmvC = vC
            if (vCa > 0) cmvAntC = vCa
          } catch (eCmv) {}
          try {
            const rBase = rodar(
              'SELECT ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimAA +
                ' THEN R.VALORVENDA ELSE 0 END),2) VDA_ANT, ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniMes +
                ' AND CX.DTNEG < ' +
                fimMes +
                ' THEN R.VALORVENDA ELSE 0 END),2) VDA_ATU ' +
                'FROM SANKHYA.AD_RENTABILIDADE R ' +
                'JOIN SANKHYA.TGFCAB CX ON CX.NUNOTA=R.NUNOTA ' +
                'WHERE CX.CODEMP=1 AND CX.STATUSNOTA=' +
                "'L' AND CX.DTNEG >= " +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimMes,
            )
            const lB = primeiraLinha(rBase)
            vendaRentAtual = n(v(lB, 1)) || 0
            vendaRentAnt = n(v(lB, 0)) || 0
          } catch (eBase) {}
        }
        if (c.canal === 'Distribuição') {
          let somaCmv = 0
          let somaCmvAnt = 0
          for (const kR of Object.keys(cmvPorRede)) somaCmv += Number(cmvPorRede[kR] || 0)
          for (const kR of Object.keys(cmvAntPorRede)) somaCmvAnt += Number(cmvAntPorRede[kR] || 0)
          if (!(somaCmv > 0)) {
            for (const rr of out.hierarquia.distrib_empresas || []) {
              somaCmv += Number(rr.cmv_valor) || 0
              somaCmvAnt += Number(rr.cmv_valor_anterior) || 0
            }
          }
          if (somaCmv > 0) cmvC = somaCmv
          if (somaCmvAnt > 0) cmvAntC = somaCmvAnt
        }
        c.variacao_qtd_aa =
          Number(c.qtd_anterior) > 0
            ? Number(
                (
                  (((Number(c.qtd) || 0) - Number(c.qtd_anterior)) / Number(c.qtd_anterior)) *
                  100
                ).toFixed(2),
              )
            : null
        const quebraC = somaCampo('quebra_valor')
        const qtdC = Number(c.qtd) || 0
        const qtdAntC = Number(c.qtd_anterior) || 0
        const realC = Number(c.realizado) || 0
        const antC = Number(c.anterior) || 0
        c.cupons = cuponsC
        c.cupons_anterior = cuponsAntC
        c.preco_medio = qtdC > 0 ? Number((realC / qtdC).toFixed(2)) : null
        c.preco_medio_anterior = qtdAntC > 0 ? Number((antC / qtdAntC).toFixed(2)) : null
        c.ticket_medio = cuponsC > 0 ? Number((realC / cuponsC).toFixed(2)) : null
        c.ticket_medio_anterior = cuponsAntC > 0 ? Number((antC / cuponsAntC).toFixed(2)) : null
        c.cmv_valor = cmvC
        c.cmv_valor_anterior = cmvAntC
        let vendaBaseCmv = 0
        if (c.canal === 'Varejo') {
          for (const vv of out.hierarquia.varejo || []) vendaBaseCmv += Number(vv.valor) || 0
        } else if (c.canal === 'Distribuição') {
          for (const rr of out.hierarquia.distrib_empresas || []) {
            vendaBaseCmv += Number(rr.realizado) || 0
          }
          if (!(vendaBaseCmv > 0)) vendaBaseCmv = realC
        } else {
          vendaBaseCmv = realC
        }
        c.cmv_pct =
          cmvC > 0 && vendaBaseCmv > 0 ? Number(((cmvC / vendaBaseCmv) * 100).toFixed(2)) : null
        let vendaBaseCmvAnt = antC
        if (c.canal === 'Varejo') {
          vendaBaseCmvAnt = 0
          for (const vv of out.hierarquia.varejo || []) {
            vendaBaseCmvAnt += Number(vv.valor_anterior ?? vv.anterior) || 0
          }
          if (!(vendaBaseCmvAnt > 0)) vendaBaseCmvAnt = antC
        } else if (c.canal === 'Distribuição') {
          vendaBaseCmvAnt = 0
          for (const rr of out.hierarquia.distrib_empresas || []) {
            vendaBaseCmvAnt += Number(rr.anterior) || 0
          }
          if (!(vendaBaseCmvAnt > 0)) vendaBaseCmvAnt = antC
        } else if (c.canal === 'Atacado' && vendaRentAnt > 0) {
          vendaBaseCmvAnt = vendaRentAnt
        }
        c.cmv_pct_anterior =
          cmvAntC > 0 && vendaBaseCmvAnt > 0
            ? Number(((cmvAntC / vendaBaseCmvAnt) * 100).toFixed(2))
            : null
        const baseCmvAtu = c.canal === 'Atacado' && vendaRentAtual > 0 ? vendaRentAtual : realC
        if (c.canal === 'Atacado' && cmvC > 0 && baseCmvAtu > 0) {
          c.cmv_pct = Number(((cmvC / baseCmvAtu) * 100).toFixed(2))
        }
        c.cmv_valor = cmvC > 0 ? cmvC : null
        c.cmv_valor_anterior = cmvAntC > 0 ? cmvAntC : null
        c.variacao_preco_aa =
          c.preco_medio > 0 && c.preco_medio_anterior > 0
            ? Number(
                (((c.preco_medio - c.preco_medio_anterior) / c.preco_medio_anterior) * 100).toFixed(
                  2,
                ),
              )
            : null
        c.variacao_cupons_aa =
          cuponsAntC > 0 ? Number((((cuponsC - cuponsAntC) / cuponsAntC) * 100).toFixed(2)) : null
        c.variacao_ticket_aa =
          c.ticket_medio > 0 && c.ticket_medio_anterior > 0
            ? Number(
                (
                  ((c.ticket_medio - c.ticket_medio_anterior) / c.ticket_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        c.variacao_cmv_aa =
          c.cmv_pct > 0 && c.cmv_pct_anterior > 0
            ? Number((c.cmv_pct - c.cmv_pct_anterior).toFixed(2))
            : null
        c.quebra_valor = quebraC
        let lojasAnt = 0
        for (const l of src) if (Number(l.anterior || 0) > 0) lojasAnt++
        c.lojas = src.filter(function (l) {
          return Number(l.valor || l.realizado || 0) > 0
        }).length
        c.lojas_anterior = lojasAnt
      }

      if (hv.erro) falhas.push('hierarquia_varejo: ' + hv.erro)
      if (hd.erro) falhas.push('hierarquia_distribuicao: ' + hd.erro)
    }

    if (at.erro) falhas.push('atacado: ' + at.erro)
    if (di.erro) falhas.push('distribuicao: ' + di.erro)
    if (va.erro) falhas.push('varejo: ' + va.erro)
    if (falhas.length) out.falhas = falhas

    try {
      out.schema_canais = 2
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', chaveCache)
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      $app.save(rec)
    } catch (errC) {
      try {
        console.log('[varejo/canais] FALHA AO GRAVAR CACHE: ' + String(errC).slice(0, 200))
      } catch (_) {}
    }

    try {
      console.log(
        '[varejo/canais] ' + metrica + ' ' + mm + '/' + ano + ' canais=' + out.canais.length,
      )
    } catch (_) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
