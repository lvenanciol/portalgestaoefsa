// ============================================================================
// EXPORTAÇÃO DA GRADE — xlsx, csv, pdf e docx (itens a / a1, 09/12/2026)
//
// O DONO: "dropdown menu no topo direito acima da grade com opções para
// exportar a grade/tela filtrada com dados do cabeçalho filtrado nos
// formatos .xlsx, .csv, .pdf e .docx".
//
// ESCOLHAS TÉCNICAS:
//  · XLSX — biblioteca `xlsx` (SheetJS), importada sob demanda.
//  · CSV  — gerado à mão, com BOM UTF-8 e separador ";". O Excel em português
//           abre ";" como coluna e o BOM preserva acentuação (senão "AÇOUGUE"
//           vira "AÃ‡OUGUE").
//  · PDF  — janela de impressão com HTML próprio (mesma técnica do módulo
//           /pen): sem dependência nova, texto selecionável.
//  · DOCX — HTML com cabeçalho MIME de Word; o Word abre nativamente.
//
// O CABEÇALHO FILTRADO (empresa, período, filtros) vai em todos os formatos.
// ============================================================================

export interface ColunaExport {
  titulo: string
  valor: (row: any) => string
  numerica?: boolean
}

export interface DadosExport {
  titulo: string
  cabecalho: Array<{ rotulo: string; valor: string }>
  colunas: ColunaExport[]
  linhas: any[]
}

function agora(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function nomeArquivo(base: string, ext: string): string {
  const limpo = String(base || 'exportacao')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _-]/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 70)
  return `${limpo}-${new Date().toISOString().slice(0, 10)}.${ext}`
}

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function matriz(d: DadosExport): string[][] {
  const out: string[][] = []
  for (const c of d.cabecalho) out.push([c.rotulo, c.valor])
  out.push([])
  out.push(d.colunas.map((c) => c.titulo))
  for (const row of d.linhas) {
    out.push(
      d.colunas.map((c) => {
        try {
          return String(c.valor(row) ?? '')
        } catch (_e) {
          return ''
        }
      }),
    )
  }
  return out
}
// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------
export function exportarCsv(d: DadosExport): void {
  const cel = (v: string) => {
    const s = String(v ?? '')
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }
  const texto = matriz(d)
    .map((l) => l.map(cel).join(';'))
    .join('\r\n')
  const blob = new Blob(['\uFEFF' + texto], { type: 'text/csv;charset=utf-8;' })
  baixar(blob, nomeArquivo(d.titulo, 'csv'))
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------
export async function exportarXlsx(d: DadosExport): Promise<void> {
  /**
   * Importada sob demanda: a biblioteca é grande e só faz sentido carregar
   * quando o usuário pede exportação — nunca no carregamento da tela.
   */
  const XLSX = await import('xlsx')
  const dados = matriz(d)
  const ws = XLSX.utils.aoa_to_sheet(dados)
  ws['!cols'] = d.colunas.map((c) => {
    let max = c.titulo.length
    for (const row of d.linhas.slice(0, 500)) {
      try {
        const t = String(c.valor(row) ?? '')
        if (t.length > max) max = t.length
      } catch (_e) {
        /* célula sem valor */
      }
    }
    return { wch: Math.min(60, Math.max(10, max + 2)) }
  })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Grade')
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  baixar(
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    nomeArquivo(d.titulo, 'xlsx'),
  )
}
// ---------------------------------------------------------------------------
// HTML comum ao PDF e ao DOCX
// ---------------------------------------------------------------------------
function corpoHtml(d: DadosExport, paraWord: boolean): string {
  const cab = d.cabecalho
    .map((c) => `<span class="meta-item"><strong>${esc(c.rotulo)}:</strong> ${esc(c.valor)}</span>`)
    .join('')
  const th = d.colunas
    .map((c) => `<th${c.numerica ? ' class="num"' : ''}>${esc(c.titulo)}</th>`)
    .join('')
  const tr = d.linhas
    .map((row) => {
      const tds = d.colunas
        .map((c) => {
          let v = ''
          try {
            v = String(c.valor(row) ?? '')
          } catch (_e) {
            v = ''
          }
          return `<td${c.numerica ? ' class="num"' : ''}>${esc(v)}</td>`
        })
        .join('')
      return `<tr>${tds}</tr>`
    })
    .join('')
  const css = paraWord
    ? `
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Calibri, Arial, sans-serif; font-size: 10pt; color: #111; }
    h1 { font-size: 15pt; margin: 0 0 4px; }
    .meta { font-size: 8pt; color: #555; margin-bottom: 10px; }
    .meta-item { margin-right: 14px; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #E8EDEB; font-size: 8pt; text-transform: uppercase; text-align: left;
         padding: 4px 5px; border: 1px solid #C9D3CF; }
    td { font-size: 9pt; padding: 3px 5px; border: 1px solid #DDE3E0; }
    .num { text-align: right; }
    .rodape { margin-top: 10px; font-size: 7.5pt; color: #666; }
  `
    : `
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
           color: #111827; margin: 0; font-size: 10px; }
    h1 { font-size: 14px; margin: 0 0 3px; letter-spacing: -.2px; }
    .meta { font-size: 8.5px; color: #5B6673; margin-bottom: 10px;
            border-bottom: 2px solid #1B5E20; padding-bottom: 7px; }
    .meta-item { margin-right: 14px; }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: 8px; text-transform: uppercase; letter-spacing: .05em; color: #6B7280;
         text-align: left; padding: 5px 6px; border-bottom: 1px solid #E3E7EC;
         background: #F8FAF9; }
    td { font-size: 9px; padding: 4px 6px; border-bottom: 1px solid #F1F4F2; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody tr:nth-child(even) { background: #FBFCFB; }
    .rodape { margin-top: 12px; font-size: 8px; color: #8A949F; }
  `
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${esc(d.titulo)}</title><style>${css}</style></head><body>
<h1>${esc(d.titulo)}</h1>
<div class="meta">${cab}</div>
<table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>
<div class="rodape">Emitido em ${agora()} · ${d.linhas.length} linha(s)</div>
</body></html>`
}

// ---------------------------------------------------------------------------
// PDF — janela de impressão (mesma técnica do módulo /pen)
// ---------------------------------------------------------------------------
export function exportarPdf(d: DadosExport): void {
  const html = corpoHtml(d, false)
  const w = window.open('', '_blank', 'width=1100,height=800')
  if (!w) {
    alert('O navegador bloqueou a janela do PDF. Libere pop-ups para este site e tente de novo.')
    return
  }
  w.document.open()
  w.document.write(html)
  w.document.close()
  setTimeout(() => {
    try {
      w.focus()
      w.print()
    } catch (_e) {
      /* usuário fechou a janela */
    }
  }, 400)
}

// ---------------------------------------------------------------------------
// DOCX — HTML com cabeçalho MIME de Word
// ---------------------------------------------------------------------------
export function exportarDocx(d: DadosExport): void {
  const html = corpoHtml(d, true)
  const blob = new Blob(['\uFEFF' + html], { type: 'application/msword;charset=utf-8' })
  baixar(blob, nomeArquivo(d.titulo, 'doc'))
}

// ---------------------------------------------------------------------------
// Ponto único — a grade chama `exportarGrade(formato, dados)`
// ---------------------------------------------------------------------------
export type FormatoExport = 'xlsx' | 'csv' | 'pdf' | 'docx'

export async function exportarGrade(fmt: FormatoExport, d: DadosExport): Promise<void> {
  if (!d || !d.colunas.length) {
    alert('Não há colunas para exportar nesta grade.')
    return
  }
  if (fmt === 'csv') return exportarCsv(d)
  if (fmt === 'xlsx') return exportarXlsx(d)
  if (fmt === 'pdf') return exportarPdf(d)
  return exportarDocx(d)
}
