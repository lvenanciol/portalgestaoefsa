import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * LOGOMARCA CASAFRUTI — usa a marca REAL da tela "Logomarcas"
 * ============================================================
 * O dono: "existe logomarca da casafruti na tela logomarcas".
 *
 * Ele está certo. Eu tinha gerado um SVG porque procurei arquivos em
 * `public/` e `src/assets/` e não achei nada com nome de marca — mas a marca
 * vive na COLEÇÃO `logomarcas`, com upload pela própria tela do PGE:
 *
 *   registro  b79pf1gm94ssmp9  · coleção pbc_3701359284
 *   empresa   Casafruti
 *   logo      icone_n5gy6a3o49.png      ← marca completa
 *   emblema   icone_xevd0wphql.png      ← só o símbolo
 *   logo_jpeg  casafruti_tfkd1ki142.jpg
 *   cor       #FFFFFF
 *
 * POR QUE BUSCAR EM TEMPO DE EXECUÇÃO
 * O arquivo é servido por `/api/files/<coleção>/<registro>/<arquivo>` e o
 * nome carrega um sufixo que muda a cada upload. Fixar o nome no código
 * quebraria a marca no próximo upload. Buscando o registro, a tela sempre
 * mostra a marca vigente — inclusive se o dono trocar pela própria tela.
 *
 * FALLBACK: se a coleção não responder (offline, permissão), desenho o
 * símbolo em SVG para a tela não ficar sem marca.
 */

export interface MarcaInfo {
  logoUrl: string | null
  emblemaUrl: string | null
  nome: string
}

/** URL pública de um arquivo do PocketBase */
function urlArquivo(registro: any, campo: string): string | null {
  const arq = registro?.[campo]
  if (!arq) return null
  try {
    const base = (pb as any).baseURL || ''
    return `${base}/api/files/${registro.collectionId}/${registro.id}/${arq}`
  } catch (_) {
    return null
  }
}

let cacheMarca: MarcaInfo | null = null
let buscaEmCurso: Promise<MarcaInfo> | null = null

/** busca (e memoiza) a marca Casafruti na coleção logomarcas */
export function useMarcaCasaFrutti(): MarcaInfo {
  const [marca, setMarca] = useState<MarcaInfo>(
    cacheMarca || { logoUrl: null, emblemaUrl: null, nome: 'CASAFRUTI' },
  )

  useEffect(() => {
    if (cacheMarca) return
    if (!buscaEmCurso) {
      buscaEmCurso = (async () => {
        try {
          const lista = await pb.collection('logomarcas').getFullList({ sort: 'empresa' })
          const reg = (lista as any[]).find(
            (r) =>
              String(r.empresa || '')
                .toLowerCase()
                .replace(/\s/g, '') === 'casafruti',
          )
          const info: MarcaInfo = {
            logoUrl: reg ? urlArquivo(reg, 'logo') || urlArquivo(reg, 'logo_jpeg') : null,
            emblemaUrl: reg ? urlArquivo(reg, 'emblema') || urlArquivo(reg, 'logo') : null,
            nome: reg?.empresa || 'CASAFRUTI',
          }
          cacheMarca = info
          return info
        } catch (_) {
          const vazio: MarcaInfo = { logoUrl: null, emblemaUrl: null, nome: 'CASAFRUTI' }
          cacheMarca = vazio
          return vazio
        } finally {
          buscaEmCurso = null
        }
      })()
    }
    let vivo = true
    buscaEmCurso.then((info) => vivo && setMarca(info))
    return () => {
      vivo = false
    }
  }, [])

  return marca
}

/** símbolo em SVG — só entra quando a imagem da coleção não carrega */
function EmblemaSVG({ tamanho, cor }: { tamanho: number; cor: string }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path
        d="M35.5 12.5A17 17 0 1 0 35.5 35.5"
        stroke={cor}
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <path d="M24.5 24.5c0-6.4 4.6-11 11-11 0 6.4-4.6 11-11 11Z" fill={cor} />
      <path
        d="M22.5 26.5c-.6-5.2-4.2-8.4-9.2-8.4.6 5.2 4.2 8.4 9.2 8.4Z"
        fill={cor}
        opacity="0.72"
      />
    </svg>
  )
}

/** marca completa: imagem da coleção + nome */
export function MarcaCasaFrutti({
  tamanho = 26,
  cor = '#1F7A4D',
  corTexto = '#0F172A',
  fonte = 14,
}: {
  tamanho?: number
  cor?: string
  corTexto?: string
  fonte?: number
}) {
  const { logoUrl } = useMarcaCasaFrutti()
  const [falhou, setFalhou] = useState(false)

  return (
    <span className="inline-flex items-center gap-2">
      {logoUrl && !falhou ? (
        <img
          src={logoUrl}
          alt="Casafruti"
          height={tamanho}
          onError={() => setFalhou(true)}
          style={{ height: tamanho, width: 'auto', maxWidth: tamanho * 4, objectFit: 'contain' }}
        />
      ) : (
        <EmblemaSVG tamanho={tamanho} cor={cor} />
      )}
      <span className="font-bold tracking-[0.02em]" style={{ color: corTexto, fontSize: fonte }}>
        CASAFRUTI
      </span>
    </span>
  )
}

/** só o símbolo (sem o nome) */
export function LogoCasaFrutti({
  tamanho = 28,
  cor = '#1F7A4D',
}: {
  tamanho?: number
  cor?: string
}) {
  const { emblemaUrl } = useMarcaCasaFrutti()
  const [falhou, setFalhou] = useState(false)

  if (emblemaUrl && !falhou) {
    return (
      <img
        src={emblemaUrl}
        alt="Casafruti"
        onError={() => setFalhou(true)}
        style={{ height: tamanho, width: 'auto', maxWidth: tamanho * 4, objectFit: 'contain' }}
      />
    )
  }
  return <EmblemaSVG tamanho={tamanho} cor={cor} />
}

export default MarcaCasaFrutti
