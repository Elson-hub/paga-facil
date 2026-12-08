import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconPlugConnected, IconRefresh, IconTrash, IconKey, IconBuildingBank, IconCreditCard, IconChecks, IconClock } from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import { supabase } from '../lib/supabase'
import { reais } from '../lib/formato'
import { dataBr, hojeIso, paraIso } from '../lib/datas'
import {
  chamar, statusCredencial, salvarCredencial, removerCredencial, listarConexoes, listarContasBanco,
  ligarContaBanco, contarPendentes, abrirPluggyConnect, lerAgenda, salvarAgenda,
  type StatusCredencial, type Conexao, type ContaBanco, type Agenda
} from '../lib/openFinance'

const SITUACOES: Record<string, { texto: string; ok: boolean }> = {
  UPDATED: { texto: 'Atualizada', ok: true },
  UPDATING: { texto: 'Atualizando…', ok: true },
  OUTDATED: { texto: 'Desatualizada — toque em Reconectar', ok: false },
  LOGIN_ERROR: { texto: 'Precisa reconectar', ok: false },
  WAITING_USER_INPUT: { texto: 'Aguardando sua confirmação', ok: false },
  WAITING_USER_ACTION: { texto: 'Aguardando sua confirmação', ok: false }
}

const dataHora = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

export default function OpenFinance() {
  const ir = useNavigate()
  const [cred, setCred] = useState<StatusCredencial | null | undefined>(undefined)
  const [editando, setEditando] = useState(false)
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [conexoes, setConexoes] = useState<Conexao[]>([])
  const [contasBanco, setContasBanco] = useState<ContaBanco[]>([])
  const [contas, setContas] = useState<{ id: string; descricao: string }[]>([])
  const [cartoes, setCartoes] = useState<{ id: string; nome: string }[]>([])
  const [pendentes, setPendentes] = useState(0)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)
  const [desde, setDesde] = useState('')
  const [agenda, setAgenda] = useState<Agenda | null | undefined>(undefined)

  async function carregar() {
    try { setCred(await statusCredencial()) } catch { setCred(null); setMsg({ ok: false, texto: 'Rode o SQL 009_open_finance.sql no Supabase para liberar esta tela.' }) }
    const [cx, cb, pd, ct, cc] = await Promise.all([
      listarConexoes(), listarContasBanco(), contarPendentes(),
      supabase.from('contas').select('id, descricao').eq('ativa', true).order('descricao'),
      supabase.from('cartoes').select('id, nome').eq('ativo', true).order('nome')
    ])
    setConexoes(cx); setContasBanco(cb); setPendentes(pd)
    try { setAgenda((await lerAgenda()) ?? { ativo: false, hora: 7, ultima_execucao: null, ultimo_resultado: null }) }
    catch { setAgenda(null) }
    setContas(ct.data ?? []); setCartoes(cc.data ?? [])
  }
  useEffect(() => { carregar() }, [])

  async function executar(nome: string, acao: () => Promise<string | void>) {
    setOcupado(nome); setMsg(null)
    try {
      const texto = await acao()
      if (texto) setMsg({ ok: true, texto })
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message || 'Algo deu errado.' })
    }
    setOcupado(null)
  }

  const salvar = (e: FormEvent) => {
    e.preventDefault()
    if (!clientId.trim() || !clientSecret.trim()) return setMsg({ ok: false, texto: 'Preencha o client_id e o client_secret.' })
    executar('salvar', async () => {
      await salvarCredencial(clientId, clientSecret)
      setClientSecret(''); setEditando(false)
      await carregar()
      await chamar('testar')
      return 'Credenciais salvas e testadas com a Pluggy.'
    })
  }

  const conectar = (itemId?: string) => executar(itemId ? `recon-${itemId}` : 'conectar', async () => {
    const { connectToken } = await chamar<{ connectToken: string }>('connect-token', itemId ? { itemId } : {})
    if (!connectToken) throw new Error('A Pluggy não devolveu o token de conexão. Tente de novo em instantes.')
    const novoItem = await abrirPluggyConnect(connectToken)
    if (!novoItem) return
    const { contas: n } = await chamar<{ contas: number }>('registrar-item', { itemId: novoItem })
    await carregar()
    return `Conexão concluída: ${n} conta(s)/cartão(ões) encontrados. Agora ligue cada um abaixo.`
  })

  const sincronizar = () => executar('sincronizar', async () => {
    if (desde && (desde < limiteMin || desde > hoje)) throw new Error('Escolha uma data dentro dos últimos 90 dias.')
    await chamar('atualizar-contas')
    const { novas } = await chamar<{ novas: number }>('sincronizar', desde ? { desde } : {})
    await carregar()
    return novas > 0 ? `${novas} transação(ões) nova(s) para revisar.` : 'Nenhuma transação nova.'
  })

  const mudarAgenda = (ativo: boolean, hora: number) => executar('agenda', async () => {
    await salvarAgenda(ativo, hora)
    setAgenda(a => ({ ultima_execucao: null, ultimo_resultado: null, ...a, ativo, hora }))
    return ativo ? `Busca automática ligada: todo dia a partir das ${String(hora).padStart(2, '0')}:00.` : 'Busca automática desligada.'
  })

  const ligar = (c: ContaBanco, valor: string) => executar(`ligar-${c.id}`, async () => {
    const destino = c.tipo === 'CREDIT'
      ? { conta_id: null, cartao_id: valor || null }
      : { conta_id: valor || null, cartao_id: null }
    await ligarContaBanco(c.id, destino)
    setContasBanco(l => l.map(x => x.id === c.id ? { ...x, ...destino } : x))
  })

  const configurado = !!cred?.configurado
  const hoje = hojeIso()
  const limiteMin = (() => { const d = new Date(); d.setDate(d.getDate() - 90); return paraIso(d) })()
  const ligadas = contasBanco.filter(c => c.conta_id || c.cartao_id).length

  return (
    <>
      <Topo titulo="Open Finance" />
      <div className="pagina">
        {msg && <p className={`caixa-aviso ${msg.ok ? 'sucesso' : 'erro'}`}>{msg.texto}</p>}

        {/* 1. Credenciais */}
        <section className="cartao formulario">
          <div className="titulo-passo"><span className="passo">1</span><h2>Credenciais da Pluggy</h2></div>
          {cred === undefined ? <p className="aviso">Carregando…</p> : configurado && !editando ? (
            <>
              <p className="destaque-info"><IconKey size={16} style={{ verticalAlign: '-3px' }} /> Configurado · client_id <b>{cred!.client_id.slice(0, 8)}…</b></p>
              <div className="foto-acoes" style={{ justifyContent: 'flex-start' }}>
                <button className="btn" disabled={!!ocupado} onClick={() => executar('testar', async () => { await chamar('testar'); return 'A Pluggy aceitou suas credenciais.' })}>
                  {ocupado === 'testar' ? 'Testando…' : 'Testar'}
                </button>
                <button className="btn" onClick={() => { setClientId(cred!.client_id); setEditando(true) }}>Trocar</button>
                <button className="btn-texto" onClick={() => window.confirm('Remover as credenciais deste usuário?') &&
                  executar('remover', async () => { await removerCredencial(); await carregar(); return 'Credenciais removidas.' })}>
                  <IconTrash size={16} />Remover
                </button>
              </div>
            </>
          ) : (
            <form className="formulario" onSubmit={salvar}>
              <details className="ajuda-passos">
                <summary>Como conseguir as credenciais</summary>
                <ol>
                  <li>Crie sua conta em <a href="https://meu.pluggy.ai" target="_blank" rel="noreferrer">meu.pluggy.ai</a> e conecte seus bancos.</li>
                  <li>Crie uma conta em <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer">dashboard.pluggy.ai</a>.</li>
                  <li>No Dashboard, crie uma aplicação e inclua o conector <b>MeuPluggy</b> nela.</li>
                  <li>Copie o <b>Client ID</b> e o <b>Client Secret</b> da aplicação e cole aqui.</li>
                </ol>
              </details>
              <div className="campo">
                <label htmlFor="cid">Client ID</label>
                <input id="cid" value={clientId} onChange={e => setClientId(e.target.value)} autoComplete="off" spellCheck={false} />
              </div>
              <div className="campo">
                <label htmlFor="csec">Client Secret</label>
                <input id="csec" type="password" value={clientSecret} onChange={e => setClientSecret(e.target.value)} autoComplete="off" spellCheck={false} />
                <small className="ajuda">Fica guardado só para você. Depois de salvo, nem o app mostra de novo.</small>
              </div>
              <button className="btn btn-principal btn-bloco" disabled={!!ocupado}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar e testar'}</button>
              {editando && <button type="button" className="btn btn-bloco" onClick={() => setEditando(false)}>Cancelar</button>}
            </form>
          )}
        </section>

        {/* 2. Conexões */}
        <section className="cartao formulario">
          <div className="titulo-passo"><span className="passo">2</span><h2>Bancos conectados</h2></div>
          {conexoes.length === 0 && <p className="aviso">Nenhuma conexão ainda. Toque em Conectar e escolha <b>MeuPluggy</b> na lista.</p>}
          {conexoes.map(c => {
            const s = SITUACOES[c.situacao ?? ''] ?? { texto: c.situacao ?? '—', ok: true }
            return (
              <div key={c.id} className="linha-conexao">
                <IconPlugConnected size={22} color={s.ok ? 'var(--receita)' : 'var(--despesa)'} />
                <span className="nome">{c.instituicao}<small style={{ color: s.ok ? undefined : 'var(--despesa)' }}>{s.texto} · {dataHora(c.atualizado_em)}</small></span>
                <button className="icone-btn" aria-label="Reconectar" title="Reconectar" disabled={!!ocupado} onClick={() => conectar(c.item_id)}><IconRefresh size={18} /></button>
                <button className="icone-btn" aria-label="Remover conexão" title="Remover" disabled={!!ocupado}
                  onClick={() => window.confirm(`Remover a conexão ${c.instituicao}? As transações já importadas continuam.`) &&
                    executar(`rem-${c.id}`, async () => { await chamar('remover-item', { itemId: c.item_id }); await carregar(); return 'Conexão removida.' })}>
                  <IconTrash size={18} color="var(--texto-3)" />
                </button>
              </div>
            )
          })}
          <button className="btn btn-principal btn-bloco" disabled={!configurado || !!ocupado} onClick={() => conectar()}>
            <IconPlugConnected size={18} />{ocupado === 'conectar' ? 'Abrindo…' : 'Conectar pelo Meu Pluggy'}
          </button>
          {!configurado && <small className="ajuda">Cadastre as credenciais no passo 1 primeiro.</small>}
        </section>

        {/* 3. Ligar contas */}
        <section className="cartao formulario">
          <div className="titulo-passo"><span className="passo">3</span><h2>Ligar contas e cartões</h2></div>
          {contasBanco.length === 0 ? <p className="aviso">As contas e cartões aparecem aqui depois de conectar.</p> : (
            <>
              <p className="aviso">Escolha para onde vão as transações de cada conta do banco. "Não importar" deixa de fora.</p>
              {contasBanco.map(c => {
                const cartao = c.tipo === 'CREDIT'
                return (
                  <div key={c.id} className="linha-ligacao">
                    <div className="linha-ligacao-topo">
                      {cartao ? <IconCreditCard size={20} /> : <IconBuildingBank size={20} />}
                      <span className="nome">{c.nome}<small>{cartao ? 'Cartão' : 'Conta'}{c.numero ? ` · ${c.numero}` : ''}{c.saldo !== null && !cartao ? ` · saldo ${reais(c.saldo)}` : ''}</small></span>
                    </div>
                    <select value={(cartao ? c.cartao_id : c.conta_id) ?? ''} onChange={e => ligar(c, e.target.value)} aria-label={`Destino de ${c.nome}`}>
                      <option value="">Não importar</option>
                      {cartao
                        ? cartoes.map(x => <option key={x.id} value={x.id}>Cartão: {x.nome}</option>)
                        : contas.map(x => <option key={x.id} value={x.id}>Conta: {x.descricao}</option>)}
                    </select>
                  </div>
                )
              })}
            </>
          )}
        </section>

        {/* 4. Buscar transações */}
        <section className="cartao formulario">
          <div className="titulo-passo"><span className="passo">4</span><h2>Trazer transações</h2></div>
          <p className="aviso">Busca as transações das contas ligadas. O Meu Pluggy atualiza os dados dos bancos uma vez por dia.</p>
          <div className="campo">
            <label htmlFor="desde">Trazer a partir de</label>
            <div className="linha-com-mais">
              <input id="desde" type="date" value={desde} min={limiteMin} max={hoje}
                onChange={e => setDesde(e.target.value)} style={{ flex: 1 }} />
              {desde && <button type="button" className="btn" onClick={() => setDesde('')}>Limpar</button>}
            </div>
            <small className="ajuda">
              {desde
                ? `Vai trazer as transações de ${dataBr(desde)} até hoje. As que já vieram antes não se repetem.`
                : 'Em branco: na primeira vez traz os últimos 90 dias; depois, a partir da última leitura.'}
            </small>
          </div>
          <button className="btn btn-principal btn-bloco" disabled={!configurado || ligadas === 0 || !!ocupado} onClick={sincronizar}>
            <IconRefresh size={18} />{ocupado === 'sincronizar' ? 'Buscando…' : 'Buscar transações agora'}
          </button>
          {ligadas === 0 && contasBanco.length > 0 && <small className="ajuda">Ligue pelo menos uma conta no passo 3.</small>}
          <button className="btn btn-bloco" onClick={() => ir('/open-finance/revisar')} disabled={pendentes === 0}>
            <IconChecks size={18} />Revisar transações {pendentes > 0 && <span className="contador">{pendentes}</span>}
          </button>
        </section>

        {/* 5. Busca automática */}
        <section className="cartao formulario">
          <div className="titulo-passo"><span className="passo">5</span><h2>Busca automática</h2></div>
          {agenda === undefined ? <p className="aviso">Carregando…</p> : agenda === null ? (
            <p className="caixa-aviso erro">Rode no Supabase o arquivo <b>supabase/011_open_finance_agendamento.sql</b> para liberar a busca automática.</p>
          ) : (
            <>
              <label className="interruptor linha-interruptor">
                <span>Buscar sozinho todo dia</span>
                <input type="checkbox" role="switch" checked={agenda.ativo} disabled={!configurado || !!ocupado}
                  onChange={e => mudarAgenda(e.target.checked, agenda.hora)} />
              </label>
              <div className="campo">
                <label htmlFor="hora">Horário</label>
                <select id="hora" value={agenda.hora} disabled={!configurado || !!ocupado}
                  onChange={e => mudarAgenda(agenda.ativo, Number(e.target.value))}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
                </select>
                <small className="ajuda">
                  O app busca a partir da última leitura e deixa as transações em <b>Revisar transações</b>,
                  esperando você autorizar. Pode atrasar até 15 minutos. O Meu Pluggy atualiza os bancos uma vez
                  por dia, então escolha um horário da manhã.
                </small>
              </div>
              <p className="destaque-info" style={{ margin: 0 }}>
                <IconClock size={16} style={{ verticalAlign: '-3px' }} /> Última busca automática:{' '}
                {agenda.ultima_execucao ? <><b>{dataHora(agenda.ultima_execucao)}</b> · {agenda.ultimo_resultado}</> : 'ainda não rodou'}
              </p>
            </>
          )}
        </section>
      </div>
    </>
  )
}
