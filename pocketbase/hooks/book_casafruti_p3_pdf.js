/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// BOOK CASAFRUTI — P3 · PDF DE UMA DATA REAL
// GET /backend/v1/casafruti/book-p3/pdf?data=AAAA-MM-DD[&baixar=1]
//
// Devolve o PDF A4 do dia, com os mesmos números da rota de leitura da P2.
//
// O QUE ESTA ROTA NÃO FAZ: não fala com o ERP e não calcula indicador. Ela lê
// `book_casafruti_diario` — a mesma tabela que a tela mostra — e desenha.
// Dia sem cálculo devolve 404 com a instrução, em vez de PDF vazio: um
// relatório em branco passaria por "dia sem movimento", que é outra coisa.
//
// ESCOPO DOS TOTAIS (as duas réguas do sistema, as mesmas da tela):
//   faturamento, cupons, quantidade, CMV e perdas  → só empresas com venda
//     própria no mês (`eh_loja`);
//   despesas e CapEx → todas as empresas (inclui ADM e CD).
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p3/pdf',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id) {
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    }

    const q = e.requestInfo().query || {}
    const data = String(q.data || '').trim()
    const baixar = String(q.baixar || '') === '1'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Informe data=AAAA-MM-DD.')
    const pd = data.split('-').map(Number)
    const vd = new Date(Date.UTC(pd[0], pd[1] - 1, pd[2]))
    if (
      vd.getUTCFullYear() !== pd[0] ||
      vd.getUTCMonth() !== pd[1] - 1 ||
      vd.getUTCDate() !== pd[2]
    ) {
      return e.badRequestError('Data inexistente.')
    }

    const linhas = []
    for (let off = 0; ; off += 200) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_diario',
        'data_ref = {:d}',
        'codemp',
        200,
        off,
        {
          d: data,
        },
      )
      for (const r of lote) linhas.push(r)
      if (lote.length < 200) break
    }
    if (!linhas.length) {
      return e.notFoundError(
        'O dia ' +
          data +
          ' ainda não foi calculado. Use "Calcular dia" na tela do Book e gere o PDF de novo.',
      )
    }

    const cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
    let par = {}
    try {
      par = JSON.parse(cfg.getString('parametros') || '{}')
    } catch (_) {
      par = {}
    }
    const metaCmv = Number(par.cmv_meta_pct) > 0 ? Number(par.cmv_meta_pct) : null
    const sinalCmv = function (p) {
      if (p === null || p === undefined || metaCmv === null) return 'nd'
      const pp = Number(par.cmv_pp_vermelho) || 0
      if (p - metaCmv >= pp) return 'vermelho'
      if (p - metaCmv > 0) return 'amarelo'
      return 'verde'
    }
    const sinalPerdas = function (p) {
      if (p === null || p === undefined) return 'nd'
      if (p >= (Number(par.perdas_pct_vermelho) || 0)) return 'vermelho'
      if (p >= (Number(par.perdas_pct_amarelo) || 0)) return 'amarelo'
      return 'verde'
    }
    /**
     * `getFloat` devolve 0 para campo nulo: usar `getRaw` preserva o nulo e
     * impede que "sem dado" vire "0,00" — a regra que vale em todo o Book.
     */
    const nv = function (rec, campo) {
      const bruto = rec.getRaw(campo)
      if (bruto === null || bruto === undefined || bruto === '') return null
      const n = Number(bruto)
      return isNaN(n) ? null : n
    }
    const r2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }

    const lojas = []
    const tot = { fat: 0, cup: 0, qtd: 0, custo: 0, perdas: 0, consumo: 0, desp: 0, capex: 0 }
    let temCusto = false
    for (const r of linhas) {
      const ehLoja = r.getBool('eh_loja')
      const fat = r.getFloat('faturamento') || 0
      const custo = nv(r, 'cmv_custo')
      const perdas = r.getFloat('perdas') || 0
      const cmvPct = fat > 0 && custo !== null ? (custo / fat) * 100 : null
      const perdasPct = fat > 0 ? (perdas / fat) * 100 : null
      if (ehLoja) {
        tot.fat += fat
        tot.cup += r.getInt('cupons') || 0
        tot.qtd += r.getFloat('qtd') || 0
        if (custo !== null) {
          tot.custo += custo
          temCusto = true
        }
      }
      tot.perdas += perdas
      tot.consumo += r.getFloat('consumo') || 0
      tot.desp += r.getFloat('despesas') || 0
      tot.capex += r.getFloat('capex') || 0
      lojas.push({
        codemp: r.getInt('codemp'),
        loja: r.getString('loja'),
        eh_loja: ehLoja,
        faturamento: r2(fat),
        cupons: r.getInt('cupons') || 0,
        ticket: r.getInt('cupons') > 0 ? r2(fat / r.getInt('cupons')) : null,
        cmv_custo: custo === null ? null : r2(custo),
        cmv_pct: cmvPct === null ? null : r2(cmvPct),
        perdas: r2(perdas),
        perdas_pct: perdasPct === null ? null : r2(perdasPct),
        consumo: r2(r.getFloat('consumo')),
        despesas: r2(r.getFloat('despesas')),
        capex: r2(r.getFloat('capex')),
        semaforo: {
          cmv: ehLoja ? sinalCmv(cmvPct === null ? null : r2(cmvPct)) : 'nd',
          perdas: ehLoja ? sinalPerdas(perdasPct === null ? null : r2(perdasPct)) : 'nd',
        },
      })
    }
    lojas.sort(function (a, b) {
      return a.codemp - b.codemp
    })
    const cmvRede = tot.fat > 0 && temCusto ? (tot.custo / tot.fat) * 100 : null
    const perdasRede = tot.fat > 0 ? (tot.perdas / tot.fat) * 100 : null
    const agora = new Date(Date.now() - 3 * 3600 * 1000)
    const p2 = function (n) {
      return ('0' + n).slice(-2)
    }

    const dados = {
      data_ref: data,
      gerado_em_br:
        p2(agora.getUTCDate()) +
        '/' +
        p2(agora.getUTCMonth() + 1) +
        '/' +
        agora.getUTCFullYear() +
        ' ' +
        p2(agora.getUTCHours()) +
        ':' +
        p2(agora.getUTCMinutes()) +
        ' (BRT)',
      lojas,
      rede: {
        faturamento: r2(tot.fat),
        cupons: tot.cup,
        qtd: r2(tot.qtd),
        ticket: tot.cup > 0 ? r2(tot.fat / tot.cup) : null,
        cmv_custo: temCusto ? r2(tot.custo) : null,
        cmv_pct: cmvRede === null ? null : r2(cmvRede),
        perdas: r2(tot.perdas),
        perdas_pct: perdasRede === null ? null : r2(perdasRede),
        consumo: r2(tot.consumo),
        despesas: r2(tot.desp),
        capex: r2(tot.capex),
      },
      semaforo: {
        cmv: sinalCmv(cmvRede === null ? null : r2(cmvRede)),
        perdas: sinalPerdas(perdasRede === null ? null : r2(perdasRede)),
      },
      limiares: par,
    }

    // O gerador vive DENTRO do handler: o JSVM registra cada arquivo de hook
    // num escopo próprio, e uma função de topo não é visível aqui dentro
    // (medido: "ReferenceError: bookPdfBytes is not defined").
    // ============================================================================
    // GERADOR DE PDF — BOOK CASAFRUTI (P3)
    // ============================================================================
    // PDF 1.4 escrito à mão, sem biblioteca: o runtime dos hooks não tem
    // dependência de PDF e instalar uma exigiria rede no build. O documento é A4
    // retrato (595 x 842 pt) com fontes Type1 padrão (Helvetica / Helvetica-Bold),
    // que todo leitor já tem embutido — nada de fonte externa para faltar.
    //
    // POR QUE ESCAPES OCTAIS: o fluxo de conteúdo é escrito em ASCII puro e cada
    // caractere fora de ASCII vira \351, \315, ... Com WinAnsiEncoding, o byte
    // 0xE9 é "é" e 0xCD é "Í". Deixar UTF-8 cru faria cada acento virar dois bytes
    // e a tabela sairia com lixo no lugar da palavra (aconteceu: "ICARA?").
    //
    // O QUE O PDF NÃO FAZ: não calcula nada. Desenha o que a rota P2 já gravou.
    // ============================================================================

    function bookPdfBytes(d) {
      // ---- tabela de acentos: Latin-1 (0xC0..0xFF) + os especiais do WinAnsi ----
      const LAT1 = 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ'
      const ACC = {}
      for (let i = 0; i < LAT1.length; i++) {
        ACC[LAT1[i]] = '\\' + (0xc0 + i).toString(8)
      }
      const ESPECIAIS = {
        '€': 0x80,
        '‚': 0x82,
        '„': 0x84,
        '…': 0x85,
        '‘': 0x91,
        '’': 0x92,
        '“': 0x93,
        '”': 0x94,
        '•': 0x95,
        '–': 0x96,
        '—': 0x97,
        '·': 0xb7,
        º: 0xba,
        ª: 0xaa,
      }
      for (const k of Object.keys(ESPECIAIS)) ACC[k] = '\\' + ESPECIAIS[k].toString(8)

      const esc = function (s) {
        let out = ''
        const t = String(s === null || s === undefined ? '' : s)
        for (let i = 0; i < t.length; i++) {
          const ch = t[i]
          if (ACC[ch]) out += ACC[ch]
          else if (ch === '\\') out += '\\\\'
          else if (ch === '(') out += '\\('
          else if (ch === ')') out += '\\)'
          else if (ch.charCodeAt(0) < 128) out += ch
          else out += '?'
        }
        return out
      }
      const dec = function (v) {
        if (v === null || v === undefined || v === '') return null
        const n = Number(String(v).replace(',', '.'))
        return isNaN(n) ? null : n
      }
      const mil = function (s) {
        return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
      }
      const brl = function (v) {
        const n = dec(v)
        if (n === null) return 'N/D'
        const p = Math.abs(n).toFixed(2).split('.')
        return (n < 0 ? '-' : '') + 'R$ ' + mil(p[0]) + ',' + p[1]
      }
      const num = function (v) {
        const n = dec(v)
        if (n === null) return 'N/D'
        return mil(String(Math.round(n)))
      }
      const pct = function (v) {
        const n = dec(v)
        if (n === null) return 'N/D'
        return n.toFixed(2).replace('.', ',') + '%'
      }
      const dataBR = function (iso) {
        const s = String(iso || '').slice(0, 10)
        const p = s.split('-')
        return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : s
      }
      const larg = function (txt, size) {
        let w = 0
        const t = String(txt)
        for (let i = 0; i < t.length; i++) {
          const ch = t[i]
          const c = ACC[ch] ? 233 : ch.charCodeAt(0)
          if (c >= 48 && c <= 57) w += 0.556
          else if (c === 46 || c === 44 || c === 58 || c === 32) w += 0.278
          else if (c === 37) w += 0.889
          else if (c === 40 || c === 41) w += 0.333
          else if (c >= 65 && c <= 90) w += 0.667
          else if (c >= 97 && c <= 122) w += 0.5
          else w += 0.556
        }
        return w * size
      }

      const W = 595
      const H = 842
      const M = 34

      const CORES = {
        tinta: [0.12, 0.13, 0.15],
        cinza: [0.42, 0.45, 0.5],
        linha: [0.85, 0.86, 0.88],
        faixa: [0.98, 0.86, 0.8],
        faixa2: [0.95, 0.93, 0.91],
        zebra: [0.975, 0.978, 0.982],
        verde: [0.06, 0.6, 0.36],
        amarelo: [0.85, 0.6, 0.05],
        vermelho: [0.8, 0.2, 0.2],
        nd: [0.62, 0.64, 0.68],
      }
      const corDe = function (s) {
        if (s === 'verde') return CORES.verde
        if (s === 'amarelo') return CORES.amarelo
        if (s === 'vermelho') return CORES.vermelho
        return CORES.nd
      }
      const SEM_TXT = {
        verde: 'no alvo',
        amarelo: 'atenção',
        vermelho: 'fora do limite',
        nd: 'sem dado',
      }

      let paginas = []
      let c = []
      const txt = function (x, y, s, size, bold, cor) {
        const col = cor || CORES.tinta
        c.push(
          'BT /' +
            (bold ? 'F2' : 'F1') +
            ' ' +
            size +
            ' Tf ' +
            col[0] +
            ' ' +
            col[1] +
            ' ' +
            col[2] +
            ' rg ' +
            x.toFixed(2) +
            ' ' +
            y.toFixed(2) +
            ' Td (' +
            esc(s) +
            ') Tj ET',
        )
      }
      const txtDir = function (xDir, y, s, size, bold, cor) {
        txt(xDir - larg(s, size), y, s, size, bold, cor)
      }
      // escreve encolhendo a fonte até caber na largura dada (nunca abaixo de 6)
      const txtCaber = function (xDir, y, s, size, maxW, bold, cor) {
        let sz = size
        while (sz > 6 && larg(s, sz) > maxW) sz -= 0.2
        txtDir(xDir, y, s, sz, bold, cor)
      }
      const rect = function (x, y, w, h, cor, stroke) {
        if (cor) {
          c.push(
            cor[0] +
              ' ' +
              cor[1] +
              ' ' +
              cor[2] +
              ' rg ' +
              x.toFixed(2) +
              ' ' +
              y.toFixed(2) +
              ' ' +
              w.toFixed(2) +
              ' ' +
              h.toFixed(2) +
              ' re f',
          )
        }
        if (stroke) {
          c.push(
            stroke[0] +
              ' ' +
              stroke[1] +
              ' ' +
              stroke[2] +
              ' RG 0.5 w ' +
              x.toFixed(2) +
              ' ' +
              y.toFixed(2) +
              ' ' +
              w.toFixed(2) +
              ' ' +
              h.toFixed(2) +
              ' re S',
          )
        }
      }
      const linha = function (x1, y1, x2, y2, cor, esp) {
        const col = cor || CORES.linha
        c.push(
          col[0] +
            ' ' +
            col[1] +
            ' ' +
            col[2] +
            ' RG ' +
            (esp || 0.5) +
            ' w ' +
            x1.toFixed(2) +
            ' ' +
            y1.toFixed(2) +
            ' m ' +
            x2.toFixed(2) +
            ' ' +
            y2.toFixed(2) +
            ' l S',
        )
      }

      const rede = d.rede || {}
      const lojas = d.lojas || []
      const sem = d.semaforo || {}
      const lim = d.limiares || {}

      // Totais por ESCOPO — as duas réguas do sistema não se misturam:
      //   lojas: faturamento, cupons, qtd, CMV, perdas de loja
      //   todas: despesas e CapEx (inclui ADM e CD)
      const soma = function (campo, soLojas) {
        let t = 0
        for (const l of lojas) {
          if (soLojas && l.eh_loja === false) continue
          t += dec(l[campo]) || 0
        }
        return t
      }
      const despLojas = soma('despesas', true)
      const capexLojas = soma('capex', true)
      const despTodas = soma('despesas', false)
      const capexTodas = soma('capex', false)

      /**
       * RÓTULO DAS EMPRESAS SEM VENDA PRÓPRIA NO MÊS.
       * Tentei inferir "CD" (fatura e não vende) e "ADM" (nem fatura) e ERREI:
       * CONDE DE BONFIM é loja, só não vendeu em nov/2026, e saía como "ADM".
       * O único fato que o dado sustenta é o critério do sistema (`eh_loja` =
       * emitiu nota de venda no mês). É esse que o PDF escreve.
       */
      const tipoDe = function (l) {
        return l.eh_loja === false ? 'sem venda no mês' : ''
      }

      const cabecalho = function (pagina, total) {
        c = []
        rect(0, H - 76, W, 76, CORES.faixa)
        txt(M, H - 42, 'BOOK CASAFRUTI', 19, true)
        txt(M, H - 60, 'Resumo executivo do dia — rede e lojas', 9, false, [0.34, 0.3, 0.27])
        txtDir(W - M, H - 40, dataBR(d.data_ref), 16, true)
        txtDir(
          W - M,
          H - 58,
          'gerado em ' + String(d.gerado_em_br || ''),
          7.5,
          false,
          [0.36, 0.32, 0.3],
        )
        if (total > 1)
          txtDir(W - M, H - 70, 'página ' + pagina + ' de ' + total, 7, false, [0.36, 0.32, 0.3])
        return H - 76 - 24
      }

      let y = cabecalho(1, 1)

      // ---- cartões de KPI da rede ----
      const cards = [
        ['FATURAMENTO', brl(rede.faturamento), null, 'lojas'],
        ['CUPONS', num(rede.cupons), null, 'lojas'],
        ['TICKET MÉDIO', brl(rede.ticket), null, 'lojas'],
        ['CMV', pct(rede.cmv_pct), sem.cmv, 'lojas'],
        ['PERDAS', brl(rede.perdas), null, 'todas as empresas'],
        ['PERDAS %', pct(rede.perdas_pct), sem.perdas, 'sobre a venda das lojas'],
        ['DESPESAS', brl(rede.despesas), null, 'todas as empresas'],
        ['CAPEX', brl(rede.capex), null, 'todas as empresas'],
      ]
      const cw = (W - 2 * M - 3 * 8) / 4
      const ch = 50
      for (let i = 0; i < cards.length; i++) {
        const x = M + (i % 4) * (cw + 8)
        const yy = y - Math.floor(i / 4) * (ch + 8) - ch
        rect(x, yy, cw, ch, null, CORES.linha)
        txt(x + 7, yy + ch - 13, cards[i][0], 6.5, true, CORES.cinza)
        txt(x + 7, yy + 20, cards[i][1], 12, true)
        txt(x + 7, yy + 8, cards[i][3], 5.8, false, CORES.cinza)
        if (cards[i][2]) {
          rect(x + cw - 12, yy + ch - 14, 5.5, 5.5, corDe(cards[i][2]))
          txtDir(
            x + cw - 16,
            yy + ch - 13,
            SEM_TXT[cards[i][2]] || cards[i][2],
            5.8,
            false,
            CORES.cinza,
          )
        }
      }
      y = y - 2 * ch - 8 - 24

      // ---- tabela por loja ----
      txt(M, y, 'DETALHE POR EMPRESA', 8.5, true, CORES.cinza)
      y -= 13
      const cols = [
        { t: 'Loja', w: 122, al: 'l' },
        { t: 'Faturamento', w: 78, al: 'r' },
        { t: 'Cupons', w: 42, al: 'r' },
        { t: 'Ticket', w: 58, al: 'r' },
        { t: 'CMV %', w: 48, al: 'r' },
        { t: 'Perdas', w: 66, al: 'r' },
        { t: 'Perdas %', w: 50, al: 'r' },
        { t: 'Despesas', w: 70, al: 'r' },
        { t: 'CapEx', w: 55, al: 'r' },
      ]
      const somaW = cols.reduce(function (a, k) {
        return a + k.w
      }, 0)
      const escala = (W - 2 * M) / somaW
      const pos = []
      let acc = M
      for (const k of cols) {
        pos.push(acc)
        acc += k.w * escala
      }
      const largCol = function (i) {
        return cols[i].w * escala - 6
      }
      const cabTab = function () {
        rect(M, y - 4, W - 2 * M, 14, CORES.faixa2)
        for (let i = 0; i < cols.length; i++) {
          if (cols[i].al === 'r')
            txtDir(pos[i] + cols[i].w * escala - 4, y, cols[i].t, 6.8, true, [0.34, 0.31, 0.29])
          else txt(pos[i] + 4, y, cols[i].t, 6.8, true, [0.34, 0.31, 0.29])
        }
        y -= 14
      }
      cabTab()

      const alturaLinha = 14.5
      const rodapeY = M + 42
      for (let i = 0; i < lojas.length; i++) {
        if (y - alturaLinha < rodapeY) {
          paginas.push(c.join('\n'))
          c = []
          y = cabecalho(paginas.length + 1, 1)
          txt(M, y, 'DETALHE POR EMPRESA (continuação)', 8.5, true, CORES.cinza)
          y -= 13
          cabTab()
        }
        const l = lojas[i]
        if (i % 2 === 1) rect(M, y - 4, W - 2 * M, alturaLinha, CORES.zebra)
        const tp = tipoDe(l)
        const ehLoja = l.eh_loja !== false
        txt(
          pos[0] + 4,
          y,
          String(l.loja || '') + (tp ? ' (' + tp + ')' : ''),
          7.6,
          false,
          ehLoja ? CORES.tinta : CORES.cinza,
        )
        // CD e ADM não têm CMV nem perdas próprias: mostrar N/D e não 0,00%
        const vals = [
          brl(l.faturamento),
          num(l.cupons),
          brl(l.ticket),
          ehLoja ? pct(l.cmv_pct) : 'N/D',
          brl(l.perdas),
          ehLoja ? pct(l.perdas_pct) : 'N/D',
          brl(l.despesas),
          brl(l.capex),
        ]
        for (let k = 0; k < vals.length; k++) {
          const idx = k + 1
          const xr = pos[idx] + cols[idx].w * escala - 4
          const corTxt =
            idx === 4 && ehLoja
              ? corDe(l.semaforo && l.semaforo.cmv)
              : idx === 6 && ehLoja
                ? corDe(l.semaforo && l.semaforo.perdas)
                : ehLoja
                  ? CORES.tinta
                  : CORES.cinza
          txtCaber(xr, y, vals[k], 7.6, largCol(idx), (idx === 4 || idx === 6) && ehLoja, corTxt)
        }
        y -= alturaLinha
        linha(M, y + 4, W - M, y + 4, CORES.linha, 0.4)
      }

      // ---- totais: cada um com o seu escopo, sem rótulo que engana ----
      y -= 3
      rect(M, y - 5, W - 2 * M, 15, CORES.faixa2)
      txt(pos[0] + 4, y, 'TOTAL DAS LOJAS', 7.6, true)
      const tLoja = [
        brl(rede.faturamento),
        num(rede.cupons),
        brl(rede.ticket),
        pct(rede.cmv_pct),
        '',
        '',
        brl(despLojas),
        brl(capexLojas),
      ]
      for (let k = 0; k < tLoja.length; k++) {
        const idx = k + 1
        if (!tLoja[k]) continue
        txtCaber(pos[idx] + cols[idx].w * escala - 4, y, tLoja[k], 7.6, largCol(idx), true)
      }
      y -= 14
      rect(M, y - 5, W - 2 * M, 15, [0.93, 0.94, 0.95])
      txt(pos[0] + 4, y, 'TOTAL GERAL (inclui ADM e CD)', 7.6, true)
      txtCaber(pos[7] + cols[7].w * escala - 4, y, brl(despTodas), 7.6, largCol(7), true)
      txtCaber(pos[8] + cols[8].w * escala - 4, y, brl(capexTodas), 7.6, largCol(8), true)
      y -= 12
      txt(
        M,
        y,
        'Perdas, Despesas e CapEx somam todas as empresas. Faturamento, cupons, ticket e CMV somam só as empresas com venda própria no mês; as demais aparecem com os seus valores e sem CMV.',
        6.4,
        false,
        CORES.cinza,
      )
      y -= 26

      // ---- como ler o semáforo ----
      txt(M, y, 'COMO LER O SEMÁFORO', 8.5, true, CORES.cinza)
      y -= 13
      const pp = String(dec(lim.cmv_pp_vermelho) || 0).replace('.', ',')
      const leg = [
        ['verde', 'CMV dentro da meta e perdas abaixo de ' + pct(lim.perdas_pct_amarelo)],
        [
          'amarelo',
          'perdas entre ' +
            pct(lim.perdas_pct_amarelo) +
            ' e ' +
            pct(lim.perdas_pct_vermelho) +
            ', ou CMV acima da meta',
        ],
        [
          'vermelho',
          'CMV ' +
            pp +
            ' p.p. ou mais acima da meta, ou perdas em ' +
            pct(lim.perdas_pct_vermelho) +
            ' ou mais',
        ],
        [
          'nd',
          'falta o dado (meta de CMV não informada, ou empresa sem venda no dia) — nunca verde por ausência',
        ],
      ]
      for (const item of leg) {
        rect(M, y, 5, 5, corDe(item[0]))
        txt(M + 10, y, SEM_TXT[item[0]] + ': ' + item[1], 7, false, CORES.cinza)
        y -= 10.5
      }
      y -= 6
      txt(
        M,
        y,
        'Fonte: as mesmas views do cálculo diário (TGFCAB, TGFITE, TGFCUS, TGFFIN) — nenhum número é calculado neste PDF.',
        6.4,
        false,
        CORES.cinza,
      )

      // ---- rodapé ----
      paginas.push(c.join('\n'))
      const totalPag = paginas.length
      for (let i = 0; i < paginas.length; i++) {
        const yy = M + 14
        const rod = []
        rod.push(
          '0.85 0.86 0.88 RG 0.5 w ' +
            M +
            ' ' +
            (yy + 9) +
            ' m ' +
            (W - M) +
            ' ' +
            (yy + 9) +
            ' l S',
        )
        const esq = 'PGE · Portal de Gestão Executivo · Book Casafruti · ' + dataBR(d.data_ref)
        rod.push('BT /F1 6.6 Tf 0.45 0.47 0.5 rg ' + M + ' ' + yy + ' Td (' + esc(esq) + ') Tj ET')
        const dir = 'página ' + (i + 1) + ' de ' + totalPag
        rod.push(
          'BT /F1 6.6 Tf 0.45 0.47 0.5 rg ' +
            (W - M - larg(dir, 6.6)).toFixed(2) +
            ' ' +
            yy +
            ' Td (' +
            esc(dir) +
            ') Tj ET',
        )
        paginas[i] = paginas[i] + '\n' + rod.join('\n')
      }

      // ---- objetos do arquivo ----
      const objs = []
      const nPag = paginas.length
      const idF1 = 3 + nPag * 2
      const idF2 = idF1 + 1
      objs[1] = '<< /Type /Catalog /Pages 2 0 R >>'
      const kids = []
      for (let i = 0; i < nPag; i++) kids.push(3 + i * 2 + ' 0 R')
      objs[2] = '<< /Type /Pages /Count ' + nPag + ' /Kids [' + kids.join(' ') + '] >>'
      for (let i = 0; i < nPag; i++) {
        const idPag = 3 + i * 2
        objs[idPag] =
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
          W +
          ' ' +
          H +
          '] ' +
          '/Resources << /Font << /F1 ' +
          idF1 +
          ' 0 R /F2 ' +
          idF2 +
          ' 0 R >> >> ' +
          '/Contents ' +
          (idPag + 1) +
          ' 0 R >>'
        const fluxo = paginas[i]
        objs[idPag + 1] = '<< /Length ' + fluxo.length + ' >>\nstream\n' + fluxo + '\nendstream'
      }
      objs[idF1] =
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
      objs[idF2] =
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'

      let pdf = '%PDF-1.4\n'
      const offsets = []
      for (let i = 1; i < objs.length; i++) {
        offsets[i] = pdf.length
        pdf += i + ' 0 obj\n' + objs[i] + '\nendobj\n'
      }
      const xrefPos = pdf.length
      pdf += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n'
      for (let i = 1; i < objs.length; i++)
        pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
      pdf +=
        'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n'

      const bytes = new Uint8Array(pdf.length)
      for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff
      return bytes
    }

    let bytes = null
    try {
      bytes = bookPdfBytes(dados)
    } catch (err) {
      try {
        console.log('[book-p3] falha ao montar PDF: ' + String(err).slice(0, 200))
      } catch (_) {}
      return e.json(500, { ok: false, erro: 'Falha ao montar o PDF: ' + String(err).slice(0, 160) })
    }

    const nome = 'book-casafruti-' + data + '.pdf'
    e.response.header().set('Content-Type', 'application/pdf')
    e.response
      .header()
      .set('Content-Disposition', (baixar ? 'attachment' : 'inline') + '; filename="' + nome + '"')
    e.response.header().set('Cache-Control', 'private, no-store')
    try {
      const audit = new Record($app.findCollectionByNameOrId('book_casafruti_auditoria'))
      audit.set('usuario', e.auth.id)
      audit.set('acao', baixar ? 'pdf_baixar' : 'pdf_ver')
      audit.set('justificativa', 'PDF do dia ' + data)
      audit.set('alteracoes', { antes: null, depois: { data_ref: data, bytes: bytes.length } })
      $app.save(audit)
    } catch (_) {}
    return e.blob(200, 'application/pdf', bytes)
  },
  $apis.requireAuth('users'),
)
