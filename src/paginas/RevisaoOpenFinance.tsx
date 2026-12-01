import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconArrowLeft, IconCheck, IconX, IconChecks, IconInbox } from '@tabler/icons-react'
import Topo from '../componentes/Topo'
import { supabase } from '../lib/supabase'
import { reais } from '../lib/formato'
import { dataBr } from '../lib/datas'
import { listarCategorias, type CategoriaComSubs } from '../lib/categorias'
import {
  transacoesPendentes, listarContasBanco, sugestoesDeCategoria, importarTransacao, ignorarTransacoes,
  type TransacaoBanco, type ContaBanco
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
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null)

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

  const tirar = (ids: string[]) => setItens(l => (l ?? []).filter(t => !ids.includes(t.id)))

  async function importar(t: TransacaoBanco) {
    const cat = escolha[t.id]
    if (!cat) return setMsg({ ok: false, texto: `Escolha a categoria de "${t.descricao}".` })
    setOcupado(t.id); setMsg(null)
    try { await importarTransacao(t, destinoDe(t), cat); tirar([t.id]) }
    catch { setMsg({ ok: false, texto: `Não foi possível importar "${t.descricao}".` }) }
    setOcupado(null)
  }

  async function ignorar(ids: string[]) {
    setOcupado('ignorar'); setMsg(null)
    try { await ignorarTransacoes(ids); tirar(ids) }
    catch { setMsg({ ok: false, texto: 'Não foi possível ignorar.' }) }
    setOcupado(null)
  }

  async function importarProntas() {
    if (!window.confirm(`Importar ${prontas.length} transação(ões) com a categoria escolhida?`)) return
    setOcupado('todas'); setMsg(null)
    let ok = 0
    for (const t of prontas) {
      try { await importarTransacao(t, destinoDe(t), escolha[t.id]); tirar([t.id]); ok++ } catch { /* segue com as outras */ }
    }
    setMsg({ ok: ok === prontas.length, texto: `${ok} de ${prontas.length} importada(s).` })
    setOcupado(null)
  }

  const voltar = <button className="icone-btn" aria-label="Voltar" onClick={() => ir('/open-finance')}><IconArrowLeft size={22} /></button>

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
            <span>Quando buscar transações novas no Open Finance, elas aparecem aqui.</span>
          </section>
        )}

        {itens && itens.length > 0 && (
          <section className="cartao formulario">
            <p className="aviso" style={{ margin: 0 }}>
              {itens.length} para revisar. Escolha a categoria e toque em <b>Lançar</b>, ou em <b>Ignorar</b> se
              não quiser trazer (por exemplo, se você já lançou à mão).
            </p>
            {prontas.length > 0 && (
              <button className="btn btn-principal btn-bloco" disabled={!!ocupado} onClick={importarProntas}>
                <IconChecks size={18} />{ocupado === 'todas' ? 'Importando…' : `Importar as ${prontas.length} que já têm categoria`}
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
                <select value={escolha[t.id] ?? ''} onChange={e => setEscolha(x => ({ ...x, [t.id]: e.target.value }))} aria-label={`Categoria de ${t.descricao}`}>
                  <option value="">Escolher categoria ({debito ? 'despesa' : 'receita'})</option>
                  {cats.map(c => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
                </select>
              )}

              <div className="item-revisao-acoes">
                <button className="btn" disabled={!!ocupado} onClick={() => ignorar([t.id])}><IconX size={16} />Ignorar</button>
                {!semDestino && !creditoCartao && (
                  <button className="btn btn-principal" disabled={!!ocupado || !escolha[t.id]} onClick={() => importar(t)}>
                    <IconCheck size={16} />{ocupado === t.id ? 'Importando…' : d.cartao_id ? 'Lançar no cartão' : debito ? 'Lançar despesa' : 'Lançar receita'}
                  </button>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </>
  )
}
