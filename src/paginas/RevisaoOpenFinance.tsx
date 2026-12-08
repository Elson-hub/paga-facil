import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconArrowLeft, IconCheck, IconX, IconChecks, IconInbox, IconLink, IconSparkles } from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import Folha from '../componentes/Folha'
import { supabase } from '../lib/supabase'
import { reais } from '../lib/formato'
import { dataBr } from '../lib/datas'
import { listarCategorias, type CategoriaComSubs } from '../lib/categorias'
import {
  transacoesPendentes, listarContasBanco, sugestoesDeCategoria, importarTransacao, ignorarTransacoes,
  lancamentosParaVincular, candidatosDe, sugestaoDe, vincularTransacao, dataDoLancamento,
  type TransacaoBanco, type ContaBanco, type LancamentoManual
} from '../lib/openFinance'

interface OpcaoCat { id: string; rotulo: string }

/** Lista "Categoria" e "Categoria › Subcategoria" num campo só. */
function opcoes(lista: CategoriaComSubs[]): OpcaoCat[] {
  return lista.filter(c => c.ativa).flatMap(c => [
    { id: c.id, rotulo: c.nome },
    ...c.subcategorias.filter(s => s.ativa).map(s => ({ id: s.id, rotulo: `${c.nome} › ${s.nome}` }))
  ])
}

export default function RevisaoOpenFinance() {
  const ir = useNavigate()
  const [itens, setItens] = useState<TransacaoBanco[] | null>(null)
  const [contasBanco, setContasBanco] = useState<Map<string, ContaBanco>>(new Map())
  const [nomes, setNomes] = useState<Map<string, string>>(new Map())
  const [catDespesa, setCatDespesa] = useState<OpcaoCat[]>([])
  const [catReceita, setCatReceita] = useState<OpcaoCat[]>([])
  const [escolha, setEscolha] = useState<Record<string, string>>({})
  const [pool, setPool] = useState<LancamentoManual[]>([])
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)

  // Folha "Vincular"
  const [vinculando, setVinculando] = useState<TransacaoBanco | null>(null)
  const [escolhido, setEscolhido] = useState<string>('')
  const [ajustar, setAjustar] = useState(true)

  useEffect(() => {
    (async () => {
      const [lista, cb, sug, d, r, ct, cc] = await Promise.all([
        transacoesPendentes(), listarContasBanco(), sugestoesDeCategoria(),
        listarCategorias('despesa'), listarCategorias('receita'),
        supabase.from('contas').select('id, descricao'), supabase.from('cartoes').select('id, nome')
      ])
      setContasBanco(new Map(cb.map(c => [c.pluggy_account_id, c] as [string, ContaBanco])))
      setNomes(new Map([
        ...(ct.data ?? []).map(c => [c.id, c.descricao] as [string, string]),
        ...(cc.data ?? []).map(c => [c.id, `Cartão ${c.nome}`] as [string, string])
      ]))
      setCatDespesa(opcoes(d)); setCatReceita(opcoes(r))
      // Sugere a categoria usada da última vez para a mesma descrição.
      const inicial: Record<string, string> = {}
      for (const t of lista) {
        const s = sug.get(t.descricao.trim().toLowerCase())
        if (s) inicial[t.id] = s
      }
      setEscolha(inicial)
      setPool(await lancamentosParaVincular(lista).catch(() => []))
      setItens(lista)
    })().catch(() => setMsg({ ok: false, texto: 'Não foi possível carregar as transações.' }))
  }, [])

  const ehDebito = (t: TransacaoBanco) => (t.tipo ? t.tipo === 'DEBIT' : t.valor < 0)
  const destinoDe = (t: TransacaoBanco) => {
    const c = contasBanco.get(t.pluggy_account_id)
    return { conta_id: c?.conta_id ?? null, cartao_id: c?.cartao_id ?? null, nomeBanco: c?.nome ?? 'Conta do banco' }
  }
  const podeImportar = (t: TransacaoBanco) => {
    const d = destinoDe(t)
    if (!d.conta_id && !d.cartao_id) return false
    if (d.cartao_id && !ehDebito(t)) return false   // pagamento/estorno no cartão: só ignorar
    return true
  }

  const prontas = useMemo(() => (itens ?? []).filter(t => podeImportar(t) && escolha[t.id]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [itens, escolha, contasBanco])

  // Sugestão de vínculo para cada transação (um lançamento só serve para uma).
  const sugestoes = useMemo(() => {
    const m = new Map<string, LancamentoManual>()
    const usados = new Set<string>()
    for (const t of itens ?? []) {
      if (!podeImportar(t)) continue
      const s = sugestaoDe(t, destinoDe(t), pool.filter(l => !usados.has(l.id)))
      if (s) { m.set(t.id, s); usados.add(s.id) }
    }
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itens, pool, contasBanco])

  const tirar = (ids: string[]) => setItens(l => (l ?? []).filter(t => !ids.includes(t.id)))

  async function importar(t: TransacaoBanco) {
    const cat = escolha[t.id]
    if (!cat) return setMsg({ ok: false, texto: `Escolha a categoria de "${t.descricao}".` })
    setOcupado(t.id); setMsg(null)
    try { await importarTransacao(t, destinoDe(t), cat); tirar([t.id]) }
    catch { setMsg({ ok: false, texto: `Não foi possível importar "${t.descricao}".` }) }
    setOcupado(null)
  }

  async function vincular(t: TransacaoBanco, l: LancamentoManual, ajustarValor: boolean) {
    setOcupado(t.id); setMsg(null)
    try {
      await vincularTransacao(t, destinoDe(t), l, ajustarValor)
      tirar([t.id])
      setPool(p => p.filter(x => x.id !== l.id))
      setVinculando(null)
      setMsg({ ok: true, texto: `"${l.descricao || 'Lançamento'}" vinculado${destinoDe(t).cartao_id ? '' : ' e baixado'}.` })
    } catch { setMsg({ ok: false, texto: `Não foi possível vincular "${t.descricao}".` }) }
    setOcupado(null)
  }

  function abrirVinculo(t: TransacaoBanco) {
    const primeiro = candidatosDe(t, destinoDe(t), pool)[0]
    setEscolhido(sugestoes.get(t.id)?.id ?? primeiro?.l.id ?? '')
    setAjustar(true)
    setVinculando(t)
  }

  async function ignorar(ids: string[]) {
    setOcupado('ignorar'); setMsg(null)
    try { await ignorarTransacoes(ids); tirar(ids) }
    catch { setMsg({ ok: false, texto: 'Não foi possível ignorar.' }) }
    setOcupado(null)
  }

  async function importarProntas() {
    if (!window.confirm(`Lançar ${prontas.length} transação(ões) com a categoria escolhida?`)) return
    setOcupado('todas'); setMsg(null)
    let ok = 0
    for (const t of prontas) {
      try { await importarTransacao(t, destinoDe(t), escolha[t.id]); tirar([t.id]); ok++ } catch { /* segue com as outras */ }
    }
    setMsg({ ok: ok === prontas.length, texto: `${ok} de ${prontas.length} lançada(s).` })
    setOcupado(null)
  }

  async function vincularSugeridas() {
    const lista = (itens ?? []).filter(t => sugestoes.has(t.id))
    if (!window.confirm(`Vincular ${lista.length} transação(ões) aos lançamentos sugeridos e dar baixa?`)) return
    setOcupado('todas'); setMsg(null)
    let ok = 0
    for (const t of lista) {
      const l = sugestoes.get(t.id)!
      try { await vincularTransacao(t, destinoDe(t), l, false); tirar([t.id]); setPool(p => p.filter(x => x.id !== l.id)); ok++ } catch { /* segue */ }
    }
    setMsg({ ok: ok === lista.length, texto: `${ok} de ${lista.length} vinculada(s).` })
    setOcupado(null)
  }

  const voltar = <button className="icone-btn" aria-label="Voltar" onClick={() => ir('/open-finance')}><IconArrowLeft size={22} /></button>

  // Dados da folha "Vincular"
  const candidatos = vinculando ? candidatosDe(vinculando, destinoDe(vinculando), pool) : []
  const selecionado = candidatos.find(c => c.l.id === escolhido)
  const valorDifere = !!vinculando && !!selecionado && selecionado.dif >= 0.01

  return (
    <>
      <Topo titulo="Revisar transações" esquerda={voltar} />
      <div className="pagina">
        {msg && <p className={`caixa-aviso ${msg.ok ? 'sucesso' : 'erro'}`}>{msg.texto}</p>}
        {!itens && !msg && <p className="aviso">Carregando…</p>}

        {itens && itens.length === 0 && (
          <section className="cartao vazio">
            <IconInbox size={32} />
            <strong>Tudo revisado</strong>
            <span>Quando chegarem transações novas do banco, elas aparecem aqui para você autorizar.</span>
          </section>
        )}

        {itens && itens.length > 0 && (
          <section className="cartao formulario">
            <p className="aviso" style={{ margin: 0 }}>
              {itens.length} para revisar. Para cada uma: <b>Lançar</b> cria o lançamento; <b>Vincular</b> liga a um
              lançamento que você já fez à mão e dá baixa nele; <b>Ignorar</b> deixa de fora.
            </p>
            {sugestoes.size > 0 && (
              <button className="btn btn-bloco" disabled={!!ocupado} onClick={vincularSugeridas}>
                <IconLink size={18} />Vincular as {sugestoes.size} sugeridas
              </button>
            )}
            {prontas.length > 0 && (
              <button className="btn btn-principal btn-bloco" disabled={!!ocupado} onClick={importarProntas}>
                <IconChecks size={18} />{ocupado === 'todas' ? 'Gravando…' : `Lançar as ${prontas.length} que já têm categoria`}
              </button>
            )}
          </section>
        )}

        {itens?.map(t => {
          const debito = ehDebito(t)
          const d = destinoDe(t)
          const semDestino = !d.conta_id && !d.cartao_id
          const creditoCartao = !!d.cartao_id && !debito
          const cats = debito ? catDespesa : catReceita
          const sug = sugestoes.get(t.id)
          return (
            <section key={t.id} className="cartao item-revisao">
              <div className="item-revisao-topo">
                <span className="nome">{t.descricao || 'Sem descrição'}
                  <small>{dataBr(t.data)} · {d.nomeBanco}{!semDestino && ` → ${nomes.get(d.cartao_id ?? d.conta_id ?? '') ?? ''}`}</small>
                </span>
                <span className="valor" style={{ color: debito ? 'var(--despesa)' : 'var(--receita)' }}>
                  {debito ? '−' : '+'} {reais(Math.abs(t.valor))}
                </span>
              </div>

              {semDestino ? (
                <small className="ajuda">Esta conta do banco não está ligada a nenhuma conta do app (passo 3).</small>
              ) : creditoCartao ? (
                <small className="ajuda">Crédito no cartão (pagamento de fatura ou estorno). O pagamento já é registrado na fatura do app; normalmente é só ignorar.</small>
              ) : (
                <>
                  {sug && (
                    <div className="sugestao-vinculo">
                      <IconSparkles size={18} />
                      <span>Parece com <b>{sug.descricao || 'lançamento'}</b>
                        <small>{d.cartao_id ? 'compra de' : sug.efetivado ? 'já pago em' : 'vence'} {dataBr(dataDoLancamento(sug))} · {reais(sug.valor)}</small>
                      </span>
                      <button className="btn" disabled={!!ocupado} onClick={() => vincular(t, sug, false)}>Vincular</button>
                    </div>
                  )}
                  <select value={escolha[t.id] ?? ''} onChange={e => setEscolha(x => ({ ...x, [t.id]: e.target.value }))} aria-label={`Categoria de ${t.descricao}`}>
                    <option value="">Escolher categoria para lançar ({debito ? 'despesa' : 'receita'})</option>
                    {cats.map(c => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
                  </select>
                </>
              )}

              <div className="item-revisao-acoes">
                <button className="btn" disabled={!!ocupado} onClick={() => ignorar([t.id])}><IconX size={16} />Ignorar</button>
                {!semDestino && !creditoCartao && (
                  <>
                    <button className="btn" disabled={!!ocupado} onClick={() => abrirVinculo(t)}><IconLink size={16} />Vincular</button>
                    <button className="btn btn-principal" disabled={!!ocupado || !escolha[t.id]} onClick={() => importar(t)}>
                      <IconCheck size={16} />{ocupado === t.id ? 'Gravando…' : 'Lançar'}
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })}
      </div>

      <Folha titulo="Vincular a um lançamento" aberta={!!vinculando} onFechar={() => setVinculando(null)}>
        {vinculando && (
          <div className="formulario">
            <p className="destaque-info" style={{ margin: 0 }}>
              Banco: <b>{vinculando.descricao || 'Sem descrição'}</b> · {dataBr(vinculando.data)} · <b>{reais(Math.abs(vinculando.valor))}</b>
            </p>
            {candidatos.length === 0 ? (
              <p className="aviso">Nenhum lançamento parecido até 45 dias desta data. Use <b>Lançar</b> para criar um novo.</p>
            ) : (
              <>
                <small className="ajuda">
                  {destinoDe(vinculando).cartao_id
                    ? 'Escolha a compra no cartão que você já lançou. Ela fica conferida com o banco.'
                    : `Escolha o lançamento que você já fez. Ele será baixado (${ehDebito(vinculando) ? 'pago' : 'recebido'}) em ${dataBr(vinculando.data)}, na conta ${nomes.get(destinoDe(vinculando).conta_id ?? '') ?? 'ligada'}.`}
                </small>
                <div className="lista-vinculo" role="radiogroup">
                  {candidatos.map(({ l, dif }) => (
                    <button key={l.id} type="button" role="radio" aria-checked={escolhido === l.id}
                      className={`opcao-vinculo ${escolhido === l.id ? 'marcada' : ''}`} onClick={() => setEscolhido(l.id)}>
                      <span className="nome">{l.descricao || 'Sem descrição'}
                        <small>
                          {l.tipo === 'despesa_cartao' ? 'Compra' : 'Vence'} {dataBr(dataDoLancamento(l))}
                          {l.tipo !== 'despesa_cartao' && (l.efetivado ? ' · já pago' : ' · pendente')}
                          {l.conta_id && nomes.get(l.conta_id) ? ` · ${nomes.get(l.conta_id)}` : ''}
                        </small>
                      </span>
                      <span className="valor" style={{ color: dif < 0.01 ? 'var(--receita)' : undefined }}>{reais(l.valor)}</span>
                    </button>
                  ))}
                </div>
                {valorDifere && (
                  <label className="interruptor linha-interruptor">
                    <span>Trocar o valor para o do banco ({reais(Math.abs(vinculando.valor))})</span>
                    <input type="checkbox" role="switch" checked={ajustar} onChange={e => setAjustar(e.target.checked)} />
                  </label>
                )}
                <button className="btn btn-principal btn-bloco" disabled={!selecionado || !!ocupado}
                  onClick={() => selecionado && vincular(vinculando, selecionado.l, valorDifere && ajustar)}>
                  <IconLink size={18} />{ocupado === vinculando.id ? 'Vinculando…' : destinoDe(vinculando).cartao_id ? 'Vincular' : 'Vincular e dar baixa'}
                </button>
              </>
            )}
          </div>
        )}
      </Folha>
    </>
  )
}
