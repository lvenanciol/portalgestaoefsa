/**
 * CADASTRO DE LOJAS — item (b) do dono, 25/12/2026
 * ================================================
 * O DONO:
 *   "Dentro da seção 'cadastros' crie tela 'cadastro lojas' com 2 abas, aba
 *    CASAFRUTI com os dados das lojas CASAFRUTI e ABA EXTRAFRUTI com subabas
 *    CARONE, EXTRABOM e DISTRIBUIÇÃO"
 *
 * DECISÃO DO DONO (25/12/2026, opção A):
 *   "As subabas CARONE / EXTRABOM mostram as lojas (cada CODPARC com sufixo
 *    -CR- / -EB-), e DISTRIBUIÇÃO deve exibir os parceiros (TGFPAR) com
 *    vendas nas empresas 4 e 10."
 *
 * DE ONDE VEM O DADO
 *   · CASAFRUTI  → ERP Sankhya Casafruti (espelho `casafruti_loja_tipo`)
 *   · EXTRAFRUTI → ERP Sankhya Extrafruti, ao vivo (bandeiras por
 *                  AD_CODCENCUS; distribuição = empresas 4 e 10)
 *
 * POR QUE NÃO TEM NÚMERO DE VENDA
 *   O dono pediu CADASTRO. Faturamento, custo e CMV já têm três telas
 *   (Casafruti Gestão, Extrafruti Gestão, card Faturamento); repetir aqui
 *   criaria uma quarta visão do mesmo dado. Distribuição mostra o acumulado
 *   de 12 meses apenas porque é ele que ORDENA a lista de parceiros.
 */
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, RefreshCw, Search } from 'lucide-react'
import { useGate } from '@/services/botoes-service'
import pb from '@/lib/pocketbase/client'

interface Loja {
  codigo: number
  codparc: number | null
  nome: string
  /** NOMEPARC completo do ERP (na Casafruti traz o código na frente) */
  nome_sankhya?: string
  cnpj: string
  /** AD_NOMEPARCSMJ — só a base Extrafruti tem a coluna (medido) */
  nome_fantasia?: string
  /** apelido definido pelo dono nesta tela; vazio = usa o nome do ERP */
  abreviado?: string
  bandeira: string
  tipo: string
  ativo: boolean
  centro_custo?: number | null
  venda_12m?: number | null
  empresas?: number | null
  origem: string
}

const SUBABAS = [
  { key: 'carone', label: 'CARONE' },
  { key: 'extrabom', label: 'EXTRABOM' },
  { key: 'distribuicao', label: 'DISTRIBUIÇÃO' },
] as const

/** 51011145000129 -> 51.011.145/0001-29 */
function formatarCnpj(v: any): string {
  const d = String(v || '').replace(/\D/g, '')
  if (d.length !== 14) return d || '—'
  return (
    d.slice(0, 2) +
    '.' +
    d.slice(2, 5) +
    '.' +
    d.slice(5, 8) +
    '/' +
    d.slice(8, 12) +
    '-' +
    d.slice(12)
  )
}

function brlMi(v: any): string {
  const x = Number(v)
  if (v === null || v === undefined || isNaN(x)) return '—'
  if (Math.abs(x) >= 1000000)
    return 'R$ ' + String(Math.trunc((x / 1000000) * 10) / 10).replace('.', ',') + 'Mi'
  if (Math.abs(x) >= 1000)
    return 'R$ ' + String(Math.trunc((x / 1000) * 10) / 10).replace('.', ',') + ' mil'
  return 'R$ ' + x.toFixed(2).replace('.', ',')
}

export default function CadastroLojasPage() {
  /**
   * GATE DA TELA — `useGate` combina o módulo na matriz CRUD do Controle de
   * Acessos com o toggle de botão. Tela nova nasce FECHADA para os grupos
   * existentes (regra do dono, 19/11/2026).
   */
  const { podeAcao } = useGate('cadastro-lojas')
  const podeVer = podeAcao('ver')
  const [aba, setAba] = useState<'casafruti' | 'extrafruti'>('casafruti')
  const [subaba, setSubaba] = useState<(typeof SUBABAS)[number]['key']>('carone')
  const [lojas, setLojas] = useState<Loja[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [avisos, setAvisos] = useState<string[]>([])
  const [busca, setBusca] = useState('')
  /**
   * NOME ABREVIADO — item (a) do dono, 25/12/2026.
   * `edicoes` guarda o que está sendo digitado (chave bandeira|código);
   * `salvando` marca a linha em gravação. O valor só vai ao servidor no blur
   * ou no Enter — digitar não dispara uma requisição por tecla.
   */
  const [edicoes, setEdicoes] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<string | null>(null)
  const [msg, setMsg] = useState('')

  const carregar = async (forcar = false) => {
    setCarregando(true)
    setErro('')
    setAvisos([])
    try {
      const qp = new URLSearchParams({ aba })
      if (aba === 'extrafruti') qp.set('subaba', subaba)
      if (forcar) qp.set('forcar', '1')
      const r = (await pb.send(`/backend/v1/cadastros/lojas?${qp.toString()}`, {
        method: 'GET',
      })) as any
      setLojas((r?.lojas || []) as Loja[])
      setAvisos((r?.avisos || []) as string[])
      if (r?.ok === false && !(r?.lojas || []).length) {
        setErro('Não foi possível ler a base do ERP. Veja o aviso abaixo.')
      }
    } catch (err: any) {
      setErro(String((err && (err.message || err.error)) || err).slice(0, 240))
      setLojas([])
    } finally {
      setCarregando(false)
    }
  }

  const chaveLoja = (l: Loja) => String(l.bandeira) + '|' + String(l.codigo)

  const salvarAbreviado = async (l: Loja) => {
    const k = chaveLoja(l)
    const valor = String(edicoes[k] !== undefined ? edicoes[k] : l.abreviado || '').trim()
    if (!valor) {
      setMsg('Informe o nome abreviado.')
      return
    }
    if (valor === (l.abreviado || '')) return
    setSalvando(k)
    setMsg('')
    try {
      await pb.send('/backend/v1/cadastros/loja-abreviado', {
        method: 'POST',
        body: {
          empresa: aba,
          bandeira: l.bandeira,
          codigo: l.codigo,
          abreviado: valor,
          nome_sankhya: l.nome_sankhya || l.nome,
        },
      })
      setLojas((prev) => prev.map((x) => (chaveLoja(x) === k ? { ...x, abreviado: valor } : x)))
      setMsg('Nome abreviado de ' + (l.nome || l.codigo) + ' gravado: ' + valor)
    } catch (err: any) {
      setMsg(
        'Falha ao gravar o abreviado: ' +
          String((err && (err.message || err.error)) || err).slice(0, 160),
      )
    } finally {
      setSalvando(null)
    }
  }

  useEffect(() => {
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, subaba])

  const visiveis = useMemo(() => {
    const q = busca
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
    if (!q) return lojas
    return lojas.filter((l) =>
      (String(l.nome) + ' ' + l.codigo)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes(q),
    )
  }, [lojas, busca])

  if (!podeVer) {
    return (
      <div className="p-8 text-[13px] text-gray-500">
        Acesso não liberado para o seu grupo. Peça ao administrador em Controle de Acessos.
      </div>
    )
  }

  return (
    <div className="p-5 max-w-[1400px] mx-auto">
      <div className="flex items-center gap-3 mb-1">
        <h1 className="text-[19px] font-semibold text-gray-900">Cadastro de Lojas</h1>
        <button
          type="button"
          onClick={() => void carregar(true)}
          disabled={carregando}
          className="ml-auto inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white text-[12px] text-gray-700 disabled:opacity-50"
          style={{ border: '1px solid #E5E7EB' }}
          title="Recarregar da base do ERP"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (carregando ? 'animate-spin' : '')} />
          Atualizar
        </button>
      </div>
      <p className="text-[12px] text-gray-500 mb-4">
        Casafruti na base do ERP Sankhya Casafruti · Carone, Extrabom e Distribuição na base do ERP
        Sankhya Extrafruti.
      </p>

      {/* ABAS */}
      <div className="flex items-center gap-1 border-b mb-0" style={{ borderColor: '#E5E7EB' }}>
        {(['casafruti', 'extrafruti'] as const).map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => {
              setAba(a)
              setBusca('')
            }}
            className={
              'px-4 h-9 text-[12.5px] font-semibold rounded-t-lg ' +
              (aba === a ? 'text-[#1F7A4D]' : 'text-gray-500 hover:text-gray-700')
            }
            style={
              aba === a
                ? { borderBottom: '2px solid #1F7A4D', background: '#F3F8F5' }
                : { borderBottom: '2px solid transparent' }
            }
          >
            {a === 'casafruti' ? 'CASAFRUTI' : 'EXTRAFRUTI'}
          </button>
        ))}
      </div>

      {/* SUBABAS da EXTRAFRUTI */}
      {aba === 'extrafruti' && (
        <div className="flex items-center gap-1 pt-3">
          {SUBABAS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => {
                setSubaba(s.key)
                setBusca('')
              }}
              className={
                'px-3 h-7 rounded-full text-[11.5px] font-medium ' +
                (subaba === s.key ? 'text-white' : 'text-gray-600 bg-gray-100 hover:bg-gray-200')
              }
              style={subaba === s.key ? { background: '#1F7A4D' } : undefined}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      {/* BUSCA */}
      <div className="flex items-center gap-2 mt-3 mb-2">
        <div className="relative">
          <Search
            className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400"
            aria-hidden="true"
          />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar loja ou código…"
            className="h-8 pl-7 pr-2 rounded-lg border text-[12px] w-64"
            style={{ borderColor: '#E5E7EB' }}
            aria-label="Buscar loja"
          />
        </div>
        <span className="text-[11.5px] text-gray-500 tabular-nums">
          {carregando ? 'carregando…' : visiveis.length + ' loja(s)'}
        </span>
      </div>

      {erro && (
        <div
          className="mb-2 flex items-start gap-2 rounded-lg p-2.5 text-[11.5px]"
          style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
        >
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>{erro}</span>
        </div>
      )}
      {msg && (
        <div
          className="mb-2 rounded-lg p-2.5 text-[11.5px]"
          style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534' }}
        >
          {msg}
        </div>
      )}
      {avisos.map((a, i) => (
        <div
          key={i}
          className="mb-2 rounded-lg p-2.5 text-[11.5px]"
          style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' }}
        >
          {a}
        </div>
      ))}

      {/* GRADE */}
      <div className="rounded-xl overflow-auto bg-white" style={{ border: '1px solid #E5E7EB' }}>
        {carregando ? (
          <div className="flex items-center justify-center gap-2 py-14 text-[12px] text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Lendo a base do ERP…
          </div>
        ) : visiveis.length === 0 ? (
          <div className="py-14 text-center text-[12px] text-gray-400">
            Nenhuma loja encontrada.
          </div>
        ) : (
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-white">
              <tr
                className="text-gray-500 text-[10.5px] text-left"
                style={{ borderBottom: '1px solid #E5E7EB' }}
              >
                <th className="px-3 py-2 font-medium text-right w-16">Cód.</th>
                <th className="px-3 py-2 font-medium">Loja</th>
                {/**
                 * CNPJ e NOME FANTASIA — item (a) do dono.
                 * CNPJ vem de TGFPAR.CGC_CPF (as duas bases) com fallback em
                 * TSIEMP.CGC; fantasia de TGFPAR.AD_NOMEPARCSMJ, que SÓ
                 * existe na base Extrafruti.
                 */}
                <th className="px-3 py-2 font-medium w-40">CNPJ</th>
                <th className="px-3 py-2 font-medium w-44">Nome fantasia</th>
                <th className="px-3 py-2 font-medium w-44">Abreviado</th>
                <th className="px-3 py-2 font-medium w-28">Bandeira</th>
                {aba === 'extrafruti' && subaba !== 'distribuicao' && (
                  <th className="px-3 py-2 font-medium w-24">Centro custo</th>
                )}
                {aba === 'extrafruti' && subaba === 'distribuicao' && (
                  <>
                    <th className="px-3 py-2 font-medium text-right w-28">Venda 12m</th>
                    <th className="px-3 py-2 font-medium text-right w-24">Empresas</th>
                  </>
                )}
                <th className="px-3 py-2 font-medium w-20">Tipo</th>
                <th className="px-3 py-2 font-medium">Origem</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((l) => (
                <tr
                  key={String(l.codigo) + l.bandeira}
                  style={{ borderBottom: '1px solid #F3F4F6' }}
                >
                  <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{l.codigo}</td>
                  <td className="px-3 py-1.5 text-gray-900 font-medium">
                    {l.nome}
                    {l.nome_sankhya && l.nome_sankhya !== l.nome && (
                      <span className="block text-[10px] text-gray-400 truncate max-w-[280px]">
                        {l.nome_sankhya}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5 tabular-nums text-gray-600 text-[11px]">
                    {formatarCnpj(l.cnpj)}
                  </td>
                  <td className="px-3 py-1.5 text-gray-600 text-[11px]">
                    {l.nome_fantasia || <span className="text-gray-300">—</span>}
                  </td>
                  {/**
                   * CAMPO ABREVIADO — editável na própria linha.
                   * O nome abreviado é APELIDO DO PGE, não cadastro do ERP:
                   * é ele que aparece na coluna "EMPRESA SEM CUSTO" (tela
                   * Corrigir custo) e em "Lojas sem custo" (itens sem custo).
                   */}
                  <td className="px-3 py-1">
                    <input
                      value={
                        edicoes[chaveLoja(l)] !== undefined
                          ? edicoes[chaveLoja(l)]
                          : l.abreviado || ''
                      }
                      onChange={(ev) =>
                        setEdicoes((p) => ({ ...p, [chaveLoja(l)]: ev.target.value }))
                      }
                      onBlur={() => void salvarAbreviado(l)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur()
                      }}
                      placeholder={l.nome ? l.nome.slice(0, 14) : 'abreviado'}
                      maxLength={40}
                      disabled={salvando === chaveLoja(l)}
                      className="h-6 w-full rounded border px-1.5 text-[11.5px] disabled:opacity-50"
                      style={{ borderColor: l.abreviado ? '#1F7A4D' : '#E5E7EB' }}
                      aria-label={'Nome abreviado de ' + (l.nome || l.codigo)}
                    />
                  </td>
                  <td className="px-3 py-1.5 text-gray-600">{l.bandeira}</td>
                  {aba === 'extrafruti' && subaba !== 'distribuicao' && (
                    <td className="px-3 py-1.5 text-right tabular-nums text-gray-600">
                      {l.centro_custo ?? '—'}
                    </td>
                  )}
                  {aba === 'extrafruti' && subaba === 'distribuicao' && (
                    <>
                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-700">
                        {brlMi(l.venda_12m)}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-600">
                        {l.empresas ?? '—'}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-1.5">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                      style={
                        l.tipo === 'NSS'
                          ? { background: '#ECFDF5', color: '#047857' }
                          : l.tipo === 'SSS'
                            ? { background: '#F3F4F6', color: '#4B5563' }
                            : { color: '#9CA3AF' }
                      }
                    >
                      {l.tipo}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-gray-400 text-[10.5px]">{l.origem}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="mt-2 text-[10px] text-gray-400">
        Fonte: ERP Sankhya (Casafruti · Extrafruti). NSS = loja nova · SSS = loja existente no ano
        anterior.
      </div>
    </div>
  )
}
