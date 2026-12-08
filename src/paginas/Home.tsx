import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  IconChevronLeft, IconChevronRight, IconBuildingBank, IconPlus, IconMinus,
  IconArrowsExchange, IconReceipt, IconCreditCard, IconPlugConnected
} from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import BotaoMais from '../componentes/BotaoMais'
import GraficosHome from '../componentes/GraficosHome'
import { supabase } from '../lib/supabase'
import { reais, nomeDoMes, somarMeses } from '../lib/formato'
import { estenderRecorrencias } from '../lib/lancamentos'
import { comprasDoMes } from '../lib/compras'
import { foraDosTotais } from '../lib/contas'
import { contarPendentes } from '../lib/openFinance'

interface Resumo {
  saldoInicial: number
  saldoAtual: number
  saldoPrevisto: number
  receitas: { feito: number; previsto: number; pendentes: number; totalPendente: number }
  despesas: { feito: number; previsto: number; pendentes: number; totalPendente: number }
  faturas: { total: number; aberto: number }
  transferencias: { total: number; quantidade: number }
  temContas: boolean
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Calcula os números da Home para o mês.
 * Receitas e despesas contam pelo vencimento; compras no cartão contam
 * no mês em que a fatura fecha. Contas "não totalizar" e de investimento ficam fora.
 */
async function carregarResumo(mes: Date): Promise<Resumo> {
  const inicio = iso(mes)
  const fim = iso(somarMeses(mes, 1))

  const [contas, efetivados, doMes, cartao, pagos, transf] = await Promise.all([
    supabase.from('contas').select('id, saldo_inicial, ativa, nao_totalizar, investimento'),
    supabase.from('lancamentos').select('tipo, valor, data_efetivacao, conta_id')
      .eq('efetivado', true).in('tipo', ['receita', 'despesa']).lt('data_efetivacao', fim),
    supabase.from('lancamentos').select('tipo, valor, efetivado, conta_id')
      .in('tipo', ['receita', 'despesa']).gte('data_vencimento', inicio).lt('data_vencimento', fim),
    comprasDoMes(inicio),
    supabase.from('pagamentos_fatura').select('valor, data, conta_id').lt('data', fim),
    supabase.from('transferencias').select('valor, data, conta_origem_id, conta_destino_id').lt('data', fim)
  ])

  // Contas marcadas "não totalizar" ou de investimento ficam fora de tudo aqui.
  const fora = new Set((contas.data ?? []).filter(foraDosTotais).map(c => c.id as string))
  const conta = (id: string | null) => !id || !fora.has(id)

  const somaContas = (contas.data ?? []).filter(c => c.ativa && conta(c.id))
    .reduce((s, c) => s + Number(c.saldo_inicial), 0)
  let antes = 0, noMes = 0
  const lancar = (data: string, v: number) => { if (data < inicio) antes += v; else noMes += v }
  for (const l of efetivados.data ?? []) {
    if (conta(l.conta_id)) lancar(l.data_efetivacao, l.tipo === 'receita' ? Number(l.valor) : -Number(l.valor))
  }
  // Pagamentos de fatura saem da conta na data do pagamento.
  for (const p of pagos.data ?? []) if (conta(p.conta_id)) lancar(p.data, -Number(p.valor))
  // Transferência entre uma conta que soma e outra que não soma muda o total
  // (ex.: aplicar no investimento tira o dinheiro do saldo).
  for (const t of transf.data ?? []) {
    const sai = conta(t.conta_origem_id), entra = conta(t.conta_destino_id)
    if (sai && !entra) lancar(t.data, -Number(t.valor))
    if (!sai && entra) lancar(t.data, Number(t.valor))
  }

  const r = { feito: 0, previsto: 0, pendentes: 0, totalPendente: 0 }
  const d = { feito: 0, previsto: 0, pendentes: 0, totalPendente: 0 }
  for (const l of doMes.data ?? []) {
    if (!conta(l.conta_id)) continue
    const alvo = l.tipo === 'receita' ? r : d
    const v = Number(l.valor)
    alvo.previsto += v
    if (l.efetivado) alvo.feito += v
    else { alvo.pendentes++; alvo.totalPendente += v }
  }

  // Faturas de cartão que FECHAM no mês (a compra conta no mês do fechamento).
  const faturas = { total: 0, aberto: 0 }
  for (const l of cartao) {
    faturas.total += l.valor
    if (l.situacao !== 'paga' && l.situacao !== 'paga_parcial') faturas.aberto += l.valor
  }

  const doMesTransf = (transf.data ?? []).filter(t => t.data >= inicio)
  const saldoInicial = somaContas + antes
  const saldoAtual = saldoInicial + noMes
  return {
    saldoInicial, saldoAtual,
    saldoPrevisto: saldoAtual + r.totalPendente - d.totalPendente - faturas.aberto,
    receitas: r, despesas: d, faturas,
    transferencias: {
      total: doMesTransf.reduce((s, t) => s + Number(t.valor), 0),
      quantidade: doMesTransf.length
    },
    temContas: (contas.data ?? []).some(c => c.ativa)
  }
}

export default function Home() {
  const [mes, setMes] = useState(() => somarMeses(new Date(), 0))
  const [aba, setAba] = useState<'despesa' | 'receita'>('despesa')
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [doBanco, setDoBanco] = useState(0)
  // Transações do Open Finance esperando autorização.
  useEffect(() => { contarPendentes().then(setDoBanco).catch(() => setDoBanco(0)) }, [])
  const ir = useNavigate()

  useEffect(() => {
    let vivo = true
    setResumo(null)
    estenderRecorrencias().then(() => carregarResumo(mes)).then(r => { if (vivo) setResumo(r) })
    return () => { vivo = false }
  }, [mes])

  const pend = aba === 'despesa' ? resumo?.despesas : resumo?.receitas
  const rotulo = aba === 'despesa' ? 'despesas' : 'receitas'
  const chaveMes = `${mes.getFullYear()}-${String(mes.getMonth() + 1).padStart(2, '0')}`

  return (
    <>
      <Topo
        estendido
        centro={
          <div className="seletor-mes">
            <button className="icone-btn" aria-label="Mês anterior" onClick={() => setMes(m => somarMeses(m, -1))}><IconChevronLeft /></button>
            <strong>{nomeDoMes(mes)}</strong>
            <button className="icone-btn" aria-label="Próximo mês" onClick={() => setMes(m => somarMeses(m, 1))}><IconChevronRight /></button>
          </div>
        }
      />
      <div className="pagina sobe">
        <section className="cartao">
          <div className="regua-linha"><i className="cheio" /><span /><i className="cheio" /><span className="tracejado" /><i /></div>
          <div className="regua">
            <div><div className="valor">{resumo ? reais(resumo.saldoInicial) : '…'}</div><small>Inicial</small></div>
            <div><div className="valor atual">{resumo ? reais(resumo.saldoAtual) : '…'}</div><small>Saldo atual</small></div>
            <div><div className="valor">{resumo ? reais(resumo.saldoPrevisto) : '…'}</div><small>Previsto</small></div>
          </div>
        </section>

        {doBanco > 0 && (
          <button className="cartao aviso-banco" onClick={() => ir('/open-finance/revisar')}>
            <span className="bolinha" style={{ background: 'var(--principal)' }}><IconPlugConnected size={20} /></span>
            <span className="nome">{doBanco} transaç{doBanco === 1 ? 'ão' : 'ões'} do banco para revisar
              <small>Toque para lançar, vincular ou ignorar</small></span>
            <IconChevronRight size={20} />
          </button>
        )}

        {resumo && !resumo.temContas && (
          <section className="cartao vazio">
            <IconBuildingBank size={32} />
            <strong>Cadastre sua primeira conta</strong>
            <span>Informe o saldo de hoje e o Paga Fácil passa a calcular tudo a partir dele.</span>
            <button className="btn btn-principal" onClick={() => ir('/contas/nova')}>Cadastrar conta</button>
          </section>
        )}

        <section className="cartao">
          <div className="abas">
            <button className={aba === 'despesa' ? 'ativa despesa' : ''} onClick={() => setAba('despesa')}>Despesas</button>
            <button className={aba === 'receita' ? 'ativa receita' : ''} onClick={() => setAba('receita')}>Receitas</button>
          </div>
          <div className="pendentes">
            <IconReceipt size={28} />
            {pend && pend.pendentes > 0 ? (
              <>
                <span>Você tem <b style={{ color: `var(--${aba})` }}>{pend.pendentes} {rotulo} pendentes</b> no total de</span>
                <strong>{reais(pend.totalPendente)}</strong>
                <button className="btn" onClick={() => ir(`/lancamentos?mes=${mes.getFullYear()}-${String(mes.getMonth() + 1).padStart(2, '0')}&tipo=${aba}&situacao=pendente`)}>Ver {rotulo} pendentes</button>
              </>
            ) : (
              <span className="aviso">Nenhuma {aba} pendente neste mês.</span>
            )}
          </div>
        </section>

        <section className="cartao">
          <h2>Visão geral</h2>
          <div className="linha-resumo" role="button" tabIndex={0} style={{ cursor: 'pointer' }} aria-label="Ver contas bancárias"
            onClick={() => ir('/contas')}>
            <span className="bolinha" style={{ background: 'var(--principal)' }}><IconBuildingBank size={20} /></span>
            <span className="nome">Contas<small>Previsto</small></span>
            <span className="valores">{reais(resumo?.saldoAtual ?? 0)}<small>{reais(resumo?.saldoPrevisto ?? 0)}</small></span>
          </div>
          <div className="linha-resumo" role="button" tabIndex={0} style={{ cursor: 'pointer' }} aria-label="Ver receitas do mês"
            onClick={() => ir(`/lancamentos?mes=${chaveMes}&tipo=receita&situacao=todas`)}>
            <span className="bolinha" style={{ background: 'var(--receita)' }}><IconPlus size={20} /></span>
            <span className="nome">Receitas<small>Previsto</small></span>
            <span className="valores">{reais(resumo?.receitas.feito ?? 0)}<small>{reais(resumo?.receitas.previsto ?? 0)}</small></span>
          </div>
          <div className="linha-resumo" role="button" tabIndex={0} style={{ cursor: 'pointer' }} aria-label="Ver despesas do mês"
            onClick={() => ir(`/lancamentos?mes=${chaveMes}&tipo=despesa&situacao=todas`)}>
            <span className="bolinha" style={{ background: 'var(--despesa)' }}><IconMinus size={20} /></span>
            <span className="nome">Despesas<small>Previsto</small></span>
            <span className="valores">{reais(resumo?.despesas.feito ?? 0)}<small>{reais(resumo?.despesas.previsto ?? 0)}</small></span>
          </div>
          <div className="linha-resumo" role="button" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => ir('/cartoes')}>
            <span className="bolinha" style={{ background: '#5B3FD1' }}><IconCreditCard size={20} /></span>
            <span className="nome">Faturas de cartão<small>Em aberto</small></span>
            <span className="valores">{reais(resumo?.faturas.total ?? 0)}<small>{reais(resumo?.faturas.aberto ?? 0)}</small></span>
          </div>
          <div className="linha-resumo" role="button" tabIndex={0} style={{ cursor: 'pointer' }}
            onClick={() => ir(`/lancamentos?mes=${mes.getFullYear()}-${String(mes.getMonth() + 1).padStart(2, '0')}&tipo=todos&situacao=todas`)}>
            <span className="bolinha" style={{ background: '#E5A50A' }}><IconArrowsExchange size={20} /></span>
            <span className="nome">Transferências entre contas
              <small>{resumo?.transferencias.quantidade ? `${resumo.transferencias.quantidade} no mês` : 'Nenhuma no mês'}</small>
            </span>
            <span className="valores">{reais(resumo?.transferencias.total ?? 0)}</span>
          </div>
        </section>

        <GraficosHome mes={mes} />
      </div>
      <BotaoMais />
    </>
  )
}
