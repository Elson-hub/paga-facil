import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { IconArrowLeft, IconPencil, IconArrowsExchange, IconCreditCard, IconInbox } from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import { supabase } from '../lib/supabase'
import { reais } from '../lib/formato'
import { paraIso, deIso, hojeIso, diaAmigavel, dataBr } from '../lib/datas'
import { IconeCategoria } from '../lib/categorias'

type Periodo = '7' | '30' | '90' | 'mes' | 'outro'

interface Mov {
  chave: string
  data: string
  descricao: string
  detalhe: string
  valor: number          // positivo entra, negativo sai
  icone: 'cat' | 'transf' | 'fatura'
  catIcone?: string | null
  catCor?: string | null
  destino: string        // rota ao tocar
}

interface Cat { id: string; nome: string; icone: string | null; cor: string | null; categoria_pai_id: string | null }

const diasAtras = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return paraIso(d) }
const inicioDoMes = () => { const d = new Date(); return paraIso(new Date(d.getFullYear(), d.getMonth(), 1)) }
const umDia = (iso: string, delta: number) => { const d = deIso(iso); d.setDate(d.getDate() + delta); return paraIso(d) }

/** Datas de início e fim (inclusive) de cada período. */
function intervalo(p: Periodo, de: string, ate: string): [string, string] {
  const hoje = hojeIso()
  if (p === '7') return [diasAtras(6), hoje]
  if (p === '30') return [diasAtras(29), hoje]
  if (p === '90') return [diasAtras(89), hoje]
  if (p === 'mes') return [inicioDoMes(), hoje]
  return de <= ate ? [de, ate] : [ate, de]
}

export default function ExtratoConta() {
  const { id } = useParams()
  const ir = useNavigate()
  const [parametros, setParametros] = useSearchParams()
  const periodo = (parametros.get('p') as Periodo) || '30'
  const [de, setDe] = useState(parametros.get('de') || diasAtras(29))
  const [ate, setAte] = useState(parametros.get('ate') || hojeIso())
  const [inicio, fim] = intervalo(periodo, de, ate)

  const [conta, setConta] = useState<{ descricao: string; saldo_inicial: number; investimento: boolean } | null>(null)
  const [movs, setMovs] = useState<Mov[] | null>(null)
  const [saldoAnterior, setSaldoAnterior] = useState(0)
  const [erro, setErro] = useState('')

  useEffect(() => {
    if (!id) return
    let vivo = true
    setMovs(null); setErro('')
    const ateFim = umDia(fim, 1) // fim exclusivo
    ;(async () => {
      const [c, lanc, transf, pagos, cats, contas] = await Promise.all([
        supabase.from('contas').select('*').eq('id', id).single(),
        supabase.from('lancamentos').select('id, tipo, descricao, valor, data_efetivacao, categoria_id')
          .eq('conta_id', id).eq('efetivado', true).in('tipo', ['receita', 'despesa']).lt('data_efetivacao', ateFim),
        supabase.from('transferencias').select('id, descricao, valor, data, conta_origem_id, conta_destino_id')
          .or(`conta_origem_id.eq.${id},conta_destino_id.eq.${id}`).lt('data', ateFim),
        supabase.from('pagamentos_fatura').select('id, valor, data, fatura:faturas(cartao_id, mes_referencia, cartao:cartoes(nome))')
          .eq('conta_id', id).lt('data', ateFim),
        supabase.from('categorias').select('id, nome, icone, cor, categoria_pai_id'),
        supabase.from('contas').select('id, descricao')
      ])
      if (c.error || !c.data) throw c.error ?? new Error('conta')
      const mapaCat = new Map(((cats.data ?? []) as Cat[]).map(x => [x.id, x] as [string, Cat]))
      const nomeConta = new Map((contas.data ?? []).map(x => [x.id, x.descricao] as [string, string]))

      let anterior = Number(c.data.saldo_inicial)
      const lista: Mov[] = []
      const incluir = (m: Mov) => { if (m.data < inicio) anterior += m.valor; else lista.push(m) }

      for (const l of lanc.data ?? []) {
        const cat = l.categoria_id ? mapaCat.get(l.categoria_id) : undefined
        const pai = cat?.categoria_pai_id ? mapaCat.get(cat.categoria_pai_id) : undefined
        incluir({
          chave: `l${l.id}`, data: l.data_efetivacao, descricao: l.descricao,
          detalhe: cat ? (pai ? `${pai.nome} › ${cat.nome}` : cat.nome) : 'Sem categoria',
          valor: l.tipo === 'receita' ? Number(l.valor) : -Number(l.valor),
          icone: 'cat', catIcone: cat?.icone ?? pai?.icone ?? null, catCor: cat?.cor ?? pai?.cor ?? null,
          destino: `/lancamentos/${l.id}`
        })
      }
      for (const t of transf.data ?? []) {
        const saiu = t.conta_origem_id === id
        incluir({
          chave: `t${t.id}`, data: t.data, descricao: t.descricao || 'Transferência',
          detalhe: saiu ? `Para ${nomeConta.get(t.conta_destino_id) ?? 'outra conta'}` : `De ${nomeConta.get(t.conta_origem_id) ?? 'outra conta'}`,
          valor: saiu ? -Number(t.valor) : Number(t.valor), icone: 'transf', destino: `/transferencias/${t.id}`
        })
      }
      type FaturaJ = { cartao_id: string; mes_referencia: string; cartao: { nome: string } | { nome: string }[] | null }
      for (const p of (pagos.data ?? []) as unknown as { id: string; valor: number; data: string; fatura: FaturaJ | FaturaJ[] | null }[]) {
        const f = Array.isArray(p.fatura) ? p.fatura[0] : p.fatura
        const cartao = f ? (Array.isArray(f.cartao) ? f.cartao[0] : f.cartao) : null
        incluir({
          chave: `p${p.id}`, data: p.data, descricao: `Pagamento da fatura${cartao ? ` ${cartao.nome}` : ''}`,
          detalhe: f ? `Fatura de ${deIso(f.mes_referencia).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}` : 'Fatura de cartão',
          valor: -Number(p.valor), icone: 'fatura',
          destino: f ? `/cartoes/${f.cartao_id}/fatura?mes=${f.mes_referencia.slice(0, 7)}` : '/cartoes'
        })
      }
      if (!vivo) return
      setConta({ descricao: c.data.descricao, saldo_inicial: Number(c.data.saldo_inicial), investimento: !!c.data.investimento })
      setSaldoAnterior(anterior)
      setMovs(lista)
    })().catch(() => vivo && setErro('Não foi possível carregar o extrato.'))
    return () => { vivo = false }
  }, [id, inicio, fim])

  const entradas = (movs ?? []).filter(m => m.valor > 0).reduce((s, m) => s + m.valor, 0)
  const saidas = (movs ?? []).filter(m => m.valor < 0).reduce((s, m) => s - m.valor, 0)
  const saldoFinal = saldoAnterior + entradas - saidas

  // Agrupa por dia (mais recente primeiro) com o saldo ao fim de cada dia.
  const porDia = useMemo(() => {
    const dias = new Map<string, Mov[]>()
    for (const m of [...(movs ?? [])].sort((a, b) => a.data.localeCompare(b.data))) {
      if (!dias.has(m.data)) dias.set(m.data, [])
      dias.get(m.data)!.push(m)
    }
    let saldo = saldoAnterior
    const lista = [...dias.entries()].map(([dia, itens]) => {
      saldo += itens.reduce((s, m) => s + m.valor, 0)
      return { dia, itens, saldo }
    })
    return lista.reverse()
  }, [movs, saldoAnterior])

  function escolher(p: Periodo) {
    const novo: Record<string, string> = { p }
    if (p === 'outro') { novo.de = de; novo.ate = ate }
    setParametros(novo, { replace: true })
  }
  function mudarData(campo: 'de' | 'ate', valor: string) {
    if (!valor) return
    if (campo === 'de') setDe(valor); else setAte(valor)
    setParametros({ p: 'outro', de: campo === 'de' ? valor : de, ate: campo === 'ate' ? valor : ate }, { replace: true })
  }

  const voltar = <button className="icone-btn" aria-label="Voltar" onClick={() => ir(conta?.investimento ? '/investimentos' : '/contas')}><IconArrowLeft size={22} /></button>
  const editar = <button className="icone-btn" aria-label="Editar conta" onClick={() => ir(`/contas/${id}`)}><IconPencil size={22} /></button>
  const OPCOES: [Periodo, string][] = [['7', '7 dias'], ['30', '30 dias'], ['90', '90 dias'], ['mes', 'Este mês'], ['outro', 'Escolher']]

  return (
    <>
      <Topo titulo={conta?.descricao ?? 'Extrato'} esquerda={voltar} direita={editar} />
      <div className="pagina">
        <div className="filtros">
          <div className="segmentos">
            {OPCOES.map(([p, nome]) => (
              <button key={p} className={periodo === p ? 'ativo' : ''} onClick={() => escolher(p)}>{nome}</button>
            ))}
          </div>
          {periodo === 'outro' ? (
            <div className="duas-colunas">
              <div className="campo"><label htmlFor="de">De</label>
                <input id="de" type="date" value={de} max={hojeIso()} onChange={e => mudarData('de', e.target.value)} /></div>
              <div className="campo"><label htmlFor="ate">Até</label>
                <input id="ate" type="date" value={ate} onChange={e => mudarData('ate', e.target.value)} /></div>
            </div>
          ) : (
            <small className="ajuda" style={{ textAlign: 'center' }}>De {dataBr(inicio)} até {dataBr(fim)}</small>
          )}
        </div>

        <section className="cartao totais-lanc extrato-totais">
          <div><small>Saldo anterior</small><strong className={saldoAnterior < 0 ? 'negativo' : ''}>{movs ? reais(saldoAnterior) : '…'}</strong></div>
          <div><small>Entradas</small><strong style={{ color: 'var(--receita)' }}>{movs ? reais(entradas) : '…'}</strong></div>
          <div><small>Saídas</small><strong style={{ color: 'var(--despesa)' }}>{movs ? reais(saidas) : '…'}</strong></div>
          <div><small>Saldo final</small><strong className={saldoFinal < 0 ? 'negativo' : ''}>{movs ? reais(saldoFinal) : '…'}</strong></div>
        </section>

        {erro && <p className="erro">{erro}</p>}
        {!movs && !erro && <p className="aviso">Carregando…</p>}

        {movs && movs.length === 0 && (
          <section className="cartao vazio">
            <IconInbox size={32} />
            <strong>Nenhuma movimentação</strong>
            <span>Só entram no extrato receitas e despesas já pagas, transferências e pagamentos de fatura desta conta.</span>
          </section>
        )}

        {porDia.map(({ dia, itens, saldo }) => (
          <section key={dia} className="grupo-dia">
            <h3 className="dia-extrato"><span>{diaAmigavel(dia)}</span><span>Saldo {reais(saldo)}</span></h3>
            <div className="cartao lista">
              {itens.map(m => (
                <button key={m.chave} className="item-lista" onClick={() => ir(m.destino)}>
                  {m.icone === 'cat' ? <IconeCategoria icone={m.catIcone ?? null} cor={m.catCor ?? null} />
                    : m.icone === 'transf' ? <span className="bolinha" style={{ background: '#E5A50A' }}><IconArrowsExchange size={20} /></span>
                    : <span className="bolinha" style={{ background: '#5B3FD1' }}><IconCreditCard size={20} /></span>}
                  <span className="nome">{m.descricao}<small>{m.detalhe}</small></span>
                  <span className="valor" style={{ color: m.valor >= 0 ? 'var(--receita)' : 'var(--despesa)' }}>
                    {m.valor >= 0 ? '+' : '−'} {reais(Math.abs(m.valor))}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
