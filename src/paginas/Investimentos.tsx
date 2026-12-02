import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconPlus, IconPigMoney, IconChevronRight } from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import { listarContas, categoriaConta, type ContaComSaldo } from '../lib/contas'
import { reais } from '../lib/formato'

/** Contas marcadas como investimento, com o saldo de cada uma e o total. */
export default function Investimentos() {
  const [contas, setContas] = useState<ContaComSaldo[] | null>(null)
  const [erro, setErro] = useState('')
  const ir = useNavigate()

  useEffect(() => {
    listarContas()
      .then(l => setContas(l.filter(c => c.investimento && c.ativa)))
      .catch(() => setErro('Não foi possível carregar os investimentos.'))
  }, [])

  const total = (contas ?? []).reduce((s, c) => s + c.saldo_atual, 0)
  const nova = () => ir('/contas/nova?investimento=1')

  return (
    <>
      <Topo titulo="Investimentos" />
      <div className="pagina">
        {erro && <p className="erro">{erro}</p>}
        {!contas && !erro && <p className="aviso">Carregando…</p>}

        {contas && contas.length === 0 && (
          <section className="cartao vazio">
            <IconPigMoney size={32} />
            <strong>Nenhum investimento</strong>
            <span>Cadastre uma conta de investimento, ou abra uma conta já existente, toque no lápis e ligue "Conta de investimento".</span>
            <button className="btn btn-principal" onClick={nova}>Cadastrar investimento</button>
          </section>
        )}

        {contas && contas.length > 0 && (
          <>
            <section className="cartao resumo-contas">
              <div><small>Total investido</small><strong className={total < 0 ? 'negativo' : ''}>{reais(total)}</strong></div>
              <div><small>Contas</small><span>{contas.length}</span></div>
            </section>

            <section className="cartao lista">
              {contas.map(c => (
                <button key={c.id} className="item-lista" onClick={() => ir(`/contas/${c.id}/extrato`)}>
                  <span className="bolinha" style={{ background: categoriaConta(c.tipo).cor }}><IconPigMoney size={20} /></span>
                  <span className="nome">{c.descricao}<small>{categoriaConta(c.tipo).nome}</small></span>
                  <span className={`valor ${c.saldo_atual < 0 ? 'negativo' : ''}`}>{reais(c.saldo_atual)}</span>
                  <IconChevronRight size={18} color="var(--texto-3)" />
                </button>
              ))}
            </section>
            <small className="ajuda" style={{ textAlign: 'center' }}>
              Estes saldos não entram nos totais da Início. Para aplicar ou resgatar, faça uma transferência entre a conta e o investimento.
            </small>
          </>
        )}
      </div>
      <button className="fab" aria-label="Novo investimento" onClick={nova}><IconPlus size={28} /></button>
    </>
  )
}
