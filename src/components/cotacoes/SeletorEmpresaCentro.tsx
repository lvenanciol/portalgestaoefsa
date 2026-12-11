import React, { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmpresaIcon } from '@/components/common/EmpresaIcon'
import { useApp } from '@/context/AppContext'
import { Search } from 'lucide-react'

// ============================================================================
// SELETOR EMPRESA + CENTRO DE RESULTADO (11/12/2026, itens a/b do dono)
// ============================================================================
//
// COMPONENTE ÚNICO usado em DOIS lugares:
//   · CotacaoFormDialog (criar cotação) — a referência que o dono pediu;
//   · CotacaoDetalhePage (editar cabeçalho) — antes era <Input> de texto livre,
//     e por isso "Casafruti" e o centro vinham digitados à mão (print do dono).
//
// Empresa: dropdown com `EmpresaIcon` (logomarca/emblema/sigla) + nome.
// Centro:  lista da TSICUS do banco da empresa, com busca — a rota escolhe a
//          TSICUS CASAFRUTI para Casafruti e a EXTRAFRUTI para as demais.
//          Trocar de empresa limpa o centro (o código de um banco não existe
//          no outro).
//
// Valor salvo: `empresa` (nome), `centro` (descrição) e `centro_codigo`
// (CODCENCUS). Centro antigo gravado como texto livre continua aparecendo como
// opção — nada do que já está no banco "desaparece" da tela.
// ============================================================================

export interface SelecaoEmpresaCentro {
  empresa: string
  centro: string
  centroCodigo: string
}

interface Centro {
  codigo: string
  descricao: string
}

interface Props {
  empresa: string
  centro: string
  centroCodigo?: string
  onChange: (v: SelecaoEmpresaCentro) => void
  /** true = campos compactos (edição do cabeçalho no detalhe da cotação) */
  compacto?: boolean
  disabled?: boolean
}

export function SeletorEmpresaCentro({
  empresa,
  centro,
  centroCodigo,
  onChange,
  compacto = false,
  disabled = false,
}: Props) {
  const { empresas } = useApp()
  const [centros, setCentros] = useState<Centro[]>([])
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [banco, setBanco] = useState('')
  const [busca, setBusca] = useState('')

  const carregarCentros = async (emp: string) => {
    setCarregando(true)
    setErro('')
    try {
      const r: any = await pb.send(
        '/backend/v1/cotacoes/centros-resultado?empresa=' + encodeURIComponent(emp || ''),
        { method: 'GET' },
      )
      if (r && r.ok) {
        setCentros(r.itens || [])
        setBanco(
          String(
            r.banco ||
              (String(emp).toLowerCase().indexOf('casafruti') >= 0 ? 'casafruti' : 'extrafruti'),
          ),
        )
        if (r.erro) setErro(String(r.erro))
      } else {
        setCentros([])
        setErro(String((r && r.erro) || 'Não foi possível ler os centros do Sankhya.'))
      }
    } catch (_e) {
      setCentros([])
      setErro('Falha ao consultar os centros de resultado.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregarCentros(empresa)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empresa])

  // Empresa gravada que não está no cadastro: mantém a opção visível.
  const empresasLista = useMemo(() => {
    const base = (empresas || []).map((e: any) => ({ id: String(e.id), nome: String(e.nome) }))
    if (empresa && !base.some((e) => e.nome === empresa)) {
      base.unshift({ id: 'manual:' + empresa, nome: empresa })
    }
    return base
  }, [empresas, empresa])

  const opcoes = useMemo(() => {
    const base = centros.slice()
    if (centro && !base.some((c) => c.descricao === centro)) {
      base.unshift({ codigo: centroCodigo || '', descricao: centro })
    }
    const t = busca.trim().toLowerCase()
    if (!t) return base
    return base.filter(
      (c) =>
        String(c.descricao).toLowerCase().indexOf(t) >= 0 ||
        String(c.codigo).toLowerCase().indexOf(t) >= 0,
    )
  }, [centros, centro, centroCodigo, busca])

  // ALINHAMENTO (item 3 do dono, 11/12/2026): o rótulo "Centro de resultado"
  // quebrava em DUAS linhas por causa da etiqueta "Sankhya Extrafruti" e
  // empurrava o campo para baixo — Empresa e Centro saíam desalinhados.
  // Agora o rótulo tem ALTURA FIXA (11px) e a etiqueta do banco fica na mesma
  // linha, truncada: todas as células da grade começam na mesma base.
  const rotulo = compacto
    ? 'flex items-center justify-between gap-1 h-[11px] overflow-hidden text-[9px] leading-[11px] uppercase tracking-wide text-muted-foreground'
    : 'flex items-center justify-between gap-1 h-[11px] overflow-hidden text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'

  return (
    <>
      <div>
        <Label className={rotulo}>Empresa</Label>
        <Select
          value={empresa || ' '}
          disabled={disabled}
          onValueChange={(v) => {
            // troca de empresa zera o centro: código de outro banco não vale
            onChange({ empresa: v === ' ' ? '' : v, centro: '', centroCodigo: '' })
          }}
        >
          <SelectTrigger className={compacto ? 'h-8 text-[12px] mt-0.5' : 'mt-1'}>
            <SelectValue placeholder="Selecione a empresa..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value=" ">
              <div className="flex items-center gap-2">
                <EmpresaIcon nome="Todas" className="h-4 w-4" />
                <span>Todas / Grupo Consolidado</span>
              </div>
            </SelectItem>
            {empresasLista.map((e) => (
              <SelectItem key={e.id} value={e.nome}>
                <div className="flex items-center gap-2">
                  <EmpresaIcon nome={e.nome} className="h-4 w-4" />
                  <span>{e.nome}</span>
                </div>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label className={rotulo}>
          <span>Centro de resultado</span>
          {banco ? (
            <span className="text-[9.5px] font-normal normal-case text-muted-foreground">
              {banco === 'casafruti' ? 'Sankhya Casafruti' : 'Sankhya Extrafruti'}
            </span>
          ) : null}
        </Label>
        <Select
          value={centro || ' '}
          disabled={disabled}
          onValueChange={(v) => {
            if (v === ' ') {
              onChange({ empresa: empresa || '', centro: '', centroCodigo: '' })
              return
            }
            const achado = centros.filter((c) => c.descricao === v)[0]
            onChange({
              empresa: empresa || '',
              centro: v,
              centroCodigo: achado ? String(achado.codigo) : centroCodigo || '',
            })
          }}
        >
          <SelectTrigger className={compacto ? 'h-8 text-[12px] mt-0.5' : 'mt-1'}>
            <SelectValue placeholder={carregando ? 'Buscando...' : 'Selecione...'} />
          </SelectTrigger>
          <SelectContent className="max-h-[300px]">
            <div className="px-2 py-1.5 sticky top-0 bg-popover z-10">
              <div className="relative">
                <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar centro..."
                  className="h-7 pl-7 text-xs"
                  onKeyDown={(e) => e.stopPropagation()}
                />
              </div>
            </div>
            <SelectItem value=" ">
              <span className="text-muted-foreground">Nenhum</span>
            </SelectItem>
            {opcoes.slice(0, 200).map((c) => (
              <SelectItem key={c.codigo + '|' + c.descricao} value={c.descricao}>
                <span className="font-mono text-[10px] text-muted-foreground mr-1.5">
                  {c.codigo}
                </span>
                {c.descricao}
              </SelectItem>
            ))}
            {opcoes.length === 0 && !carregando ? (
              <div className="px-2 py-2 text-[11px] text-muted-foreground">
                Nenhum centro encontrado
              </div>
            ) : null}
          </SelectContent>
        </Select>
        {erro ? <p className="mt-1 text-[10.5px] text-amber-700">{erro}</p> : null}
      </div>
    </>
  )
}
