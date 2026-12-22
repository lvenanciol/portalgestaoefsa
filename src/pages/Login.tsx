import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Leaf, Mail, Lock, Eye, EyeOff, Loader2 } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { rotaPosLogin, carregarPermissoes } from '@/services/permissoes-service'
import pb from '@/lib/pocketbase/client'
import { Relogio } from '@/components/common/Relogio'

// LOGIN (22/10): logomarca(s) reais da coleção logomarcas no topo do card.
// Mais de uma empresa com imagem → ALTERNÂNCIA a cada 2s com fade suave.
// v3 (22/10): cor de FUNDO do quadrado = cor da identidade da logomarca
// (registro.cor — ex. Casafruti #FFFFFF), conforme pedido do dono.
export default function Login() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [lembrar, setLembrar] = useState(true)
  const [showSenha, setShowSenha] = useState(false)
  const [erro, setErro] = useState('')
  /**
   * Storage estava cheio e já foi purgado — o próximo clique tende a passar.
   * Muda o rótulo do botão e o tom da mensagem para o usuário entender que
   * não é problema de senha.
   */
  const [quotaResolvida, setQuotaResolvida] = useState(false)
  const [loading, setLoading] = useState(false)
  const [recuperar, setRecuperar] = useState(false)
  const [msgRecuperar, setMsgRecuperar] = useState('')

  // Logos de imagem (png/jpg/svg/webp) + cor de fundo da identidade
  const [logos, setLogos] = useState<{ url: string; cor: string }[]>([])
  const [logoIdx, setLogoIdx] = useState(0)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      // 1. Tenta carregar via SDK PocketBase (se tiver permissão de leitura)
      try {
        const registros = await pb.collection('logomarcas').getFullList({
          filter: 'ativo = true',
          sort: 'empresa',
        })
        if (registros && registros.length > 0) {
          const urls = registros
            .map((l: any) => {
              // Fonte da marca: LOGOMARCA (arte completa). O emblema pode ter sido
              // gerado no modo "Preencher Espaço" (cover) e sair cortado — a logo
              // com object-contain no quadrado nunca corta.
              const campo = l.logo || l.emblema
              if (!campo) return null
              const ext = String(campo).split('?')[0].split('.').pop()?.toLowerCase() || ''
              const ehImagem = ['png', 'jpg', 'jpeg', 'svg', 'webp'].includes(ext)
              if (!ehImagem) return null
              return {
                url: pb.files.getURL(l, campo),
                cor: String(l.cor || '#1B5E20'),
              }
            })
            .filter((item): item is { url: string; cor: string } => item !== null)

          if (vivo && urls.length > 0) {
            setLogos(urls)
            return
          }
        }
      } catch (_) {
        // Prossegue para fallback se collection restrita
      }

      // 2. Tenta carregar via endpoint público de logos
      try {
        const r = (await pb.send('/backend/v1/public/logos', { method: 'GET' })) as any
        const urls = ((r && r.logos) || [])
          .map((l: any) => {
            // Mesma prioridade do SDK: logo (completa) antes do emblema (pode estar cortado)
            const urlFinal = l.logoUrl || l.iconeUrl || l.emblemaUrl
            const campo = l.logo || l.emblema
            const urlResolvida =
              urlFinal ||
              (campo ? pb.files.getURL({ collectionId: 'logomarcas', id: l.id }, campo) : '')
            if (!urlResolvida) return null
            return {
              url: urlResolvida,
              cor: String(l.cor || '#1B5E20'),
            }
          })
          .filter((item: any): item is { url: string; cor: string } => item !== null)

        if (vivo && urls.length > 0) {
          setLogos(urls)
          return
        }
      } catch {
        /* intentionally ignored */
      }

      // 3. Fallback estático com os ícones das empresas do grupo
      if (vivo) {
        setLogos([
          { url: '/apple-touch-icon.png', cor: '#1B5E20' },
          { url: '/icon-192.png', cor: '#1B5E20' },
        ])
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  // Rotação a cada 2s quando há mais de uma logo
  useEffect(() => {
    if (logos.length < 2) return
    const t = setInterval(() => setLogoIdx((i) => (i + 1) % logos.length), 2000)
    return () => clearInterval(t)
  }, [logos])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErro('')
    setLoading(true)
    const { error } = await signIn(email, senha)
    setLoading(false)
    if (error) {
      /**
       * ERRO DE ARMAZENAMENTO NÃO É ERRO DE SENHA — 22/12/2026.
       * ======================================================
       * O dono mandou print do login mostrando
       *   "Failed to execute 'setItem' on 'Storage': Setting the value of
       *    'pocketbase_auth' exceeded the quota."
       * O `getErrorMessage` repassava o texto cru do navegador: o usuário lê
       * uma frase sobre storage numa tela de senha e não sabe o que fazer.
       *
       * Quando `signIn` marca `tipo: 'quota'`, ele JÁ purgou o cache e só
       * falta o usuário clicar de novo. Aqui mostramos exatamente isso, e
       * marcamos `quotaResolvida` para o botão aparecer como "Tentar
       * novamente" em vez de repetir o mesmo texto de credencial.
       */
      const tipo = String((error as any)?.tipo || '')
      if (tipo === 'quota') {
        setErro(
          String((error as any)?.message || '') ||
            'O armazenamento do navegador está cheio. Limpei o cache do portal; clique em Entrar novamente.',
        )
        setQuotaResolvida(true)
      } else {
        setErro(getErrorMessage(error) || 'Credenciais inválidas.')
      }
      return
    }
    // TAREFA ALERTAS (12/11/2026): destino pós-login dependente de permissão —
    // com dashboard → "/", sem → /inicio (ou primeira tela concedida, caso do
    // Suprimentos → Tarefas & Agenda).
    //
    // ITEM h — 22/12/2026: esta era a SEGUNDA busca de `grupos_permissao` no
    // login. `signIn` já dispara `usePermissoes`, que limpa o cache e busca as
    // permissões do usuário novo; esta linha limpava de novo e buscava outra
    // vez, em paralelo. Duas requisições idênticas, e a segunda ainda podia
    // apagar o cache que a primeira tinha acabado de preencher.
    //
    // O cache JÁ está limpo aqui: `signIn` chama `authWithPassword`, e
    // `usePermissoes` invalida pelo id do usuário. Não precisa limpar de novo.
    // Se o cache estiver vazio (caso normal), `carregarPermissoes` deduplica
    // com a busca que o hook já disparou, em vez de abrir outra.
    const perm = await carregarPermissoes()
    navigate(rotaPosLogin(perm), { replace: true })
  }

  const handleRecuperar = async () => {
    setMsgRecuperar('')
    if (!email) {
      setMsgRecuperar('Informe seu e-mail acima para recuperar a senha.')
      return
    }
    try {
      await pb.collection('users').requestPasswordReset(email)
      setMsgRecuperar('Instruções enviadas para o seu e-mail.')
    } catch (_) {
      setMsgRecuperar('Não foi possível enviar. Verifique o e-mail informado.')
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F3F4F6] p-4">
      {/* RELÓGIO — TASK b, 13/12/2026. Esta tela fica FORA do <Layout>, então
          o relógio do Topbar não aparece aqui. Fixo no canto superior direito
          (o dono pediu "todas as telas abertas") e discreto: não compete com
          o card de login. */}
      <div className="fixed top-4 right-4 sm:top-6 sm:right-6 z-10">
        <Relogio className="text-gray-500" />
      </div>

      <div className="w-full max-w-md">
        {/* Card de login */}
        <div className="bg-white rounded-2xl border border-[#E5E7EB] shadow-sm p-8">
          <div className="flex flex-col items-center mb-8">
            {/* Cor de fundo = cor da identidade da logomarca (dono 22/10) */}
            <div
              className="h-16 w-16 rounded-2xl flex items-center justify-center mb-4 overflow-hidden relative border border-gray-200"
              style={{
                backgroundColor: logos.length > 0 ? logos[logoIdx % logos.length].cor : '#1B5E20',
              }}
            >
              {logos.length > 0 ? (
                <img
                  key={logos[logoIdx % logos.length].url}
                  src={logos[logoIdx % logos.length].url}
                  alt="Logomarca"
                  className="h-full w-full object-contain p-1.5 animate-in fade-in duration-500"
                />
              ) : (
                <Leaf className="h-8 w-8 text-white" />
              )}
            </div>
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">extrafruti</h1>
            <p className="text-[13px] text-gray-500 mt-0.5">Portal de Gestão Executivo</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                E-mail
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    // mexer no formulário limpa o aviso anterior
                    if (erro) setErro('')
                    if (quotaResolvida) setQuotaResolvida(false)
                  }}
                  placeholder="seu@email.com.br"
                  className="w-full h-11 pl-10 pr-3 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/20 focus:border-[#1B5E20]/40 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type={showSenha ? 'text' : 'password'}
                  required
                  value={senha}
                  onChange={(e) => {
                    setSenha(e.target.value)
                    if (erro) setErro('')
                    if (quotaResolvida) setQuotaResolvida(false)
                  }}
                  placeholder="••••••••"
                  className="w-full h-11 pl-10 pr-10 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/20 focus:border-[#1B5E20]/40 transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowSenha((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
                  aria-label={showSenha ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lembrar}
                  onChange={(e) => setLembrar(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-[#1B5E20] focus:ring-[#1B5E20]/30"
                />
                <span className="text-[13px] text-gray-600 font-medium">Lembrar-me</span>
              </label>
              <button
                type="button"
                onClick={handleRecuperar}
                className="text-[13px] font-semibold text-[#1B5E20] hover:underline focus:outline-none"
              >
                Recuperar senha
              </button>
            </div>

            {erro && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[13px] text-red-700 font-medium">
                {erro}
              </div>
            )}
            {msgRecuperar && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[13px] text-[#1B5E20] font-medium">
                {msgRecuperar}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded-lg bg-[#1B5E20] hover:bg-[#0F3D13] text-white text-sm font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-[#1B5E20]/40 disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading ? 'Entrando...' : quotaResolvida ? 'Tentar novamente' : 'Entrar'}
            </button>
          </form>
        </div>

        <p className="text-center text-[11px] text-gray-400 mt-6">
          Portal de Gestão Executiva — Extrafruti · Casafruti · FoldBox · LL5
        </p>
      </div>
    </div>
  )
}
