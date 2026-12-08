import { supabase } from './supabase'
import { criarCompra } from './compras'

export interface StatusCredencial { configurado: boolean; client_id: string; alterado_em: string }
export interface Conexao { id: string; item_id: string; instituicao: string | null; situacao: string | null; atualizado_em: string | null }
export interface ContaBanco {
  id: string; item_id: string; pluggy_account_id: string; nome: string; tipo: string | null; subtipo: string | null
  numero: string | null; saldo: number | null; conta_id: string | null; cartao_id: string | null; ultima_sincronizacao: string | null
}
export interface TransacaoBanco {
  id: string; pluggy_tx_id: string; pluggy_account_id: string; data: string; descricao: string
  valor: number; tipo: string | null; situacao: string; categoria_id: string | null
}

/** Chama o serviço open-finance (Edge Function) e devolve a resposta ou lança a mensagem de erro. */
export async function chamar<T = Record<string, unknown>>(acao: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke('open-finance', { body: { acao, ...extra } })
  if (error) {
    // A mensagem amigável vem no corpo da resposta de erro.
    let msg = 'Não foi possível falar com o serviço de Open Finance. Ele já foi publicado no Supabase?'
    try {
      const corpo = await (error as { context?: Response }).context?.json()
      if (corpo?.erro) msg = corpo.erro
    } catch { /* mantém a mensagem padrão */ }
    throw new Error(msg)
  }
  if (data?.erro) throw new Error(data.erro)
  // Confere se quem respondeu é mesmo o serviço do Paga Fácil (e não o exemplo do Supabase).
  if (data?.servico !== 'paga-facil-open-finance') {
    throw new Error('O serviço "open-finance" no Supabase não está com o código do Paga Fácil. Abra Edge Functions → open-finance, troque todo o código pelo arquivo supabase/functions/open-finance/index.ts e clique em Deploy.')
  }
  return data as T
}

export async function statusCredencial(): Promise<StatusCredencial | null> {
  const { data, error } = await supabase.rpc('status_open_finance')
  if (error) throw error
  const linha = Array.isArray(data) ? data[0] : data
  return linha ? (linha as StatusCredencial) : null
}

export async function salvarCredencial(clientId: string, clientSecret: string) {
  const { error } = await supabase.rpc('salvar_credenciais_open_finance', { p_client_id: clientId, p_client_secret: clientSecret })
  if (error) throw error
}

export async function removerCredencial() {
  const { error } = await supabase.rpc('remover_credenciais_open_finance')
  if (error) throw error
}

export async function listarConexoes(): Promise<Conexao[]> {
  const { data } = await supabase.from('of_conexoes').select('id, item_id, instituicao, situacao, atualizado_em').order('criado_em')
  return (data ?? []) as Conexao[]
}

export async function listarContasBanco(): Promise<ContaBanco[]> {
  const { data } = await supabase.from('of_contas')
    .select('id, item_id, pluggy_account_id, nome, tipo, subtipo, numero, saldo, conta_id, cartao_id, ultima_sincronizacao').order('nome')
  return ((data ?? []) as ContaBanco[]).map(c => ({ ...c, saldo: c.saldo === null ? null : Number(c.saldo) }))
}

/** Liga uma conta do banco a uma conta OU a um cartão do app (ou desliga). */
export async function ligarContaBanco(id: string, destino: { conta_id: string | null; cartao_id: string | null }) {
  const { error } = await supabase.from('of_contas').update(destino).eq('id', id)
  if (error) throw error
}

export async function transacoesPendentes(): Promise<TransacaoBanco[]> {
  const { data } = await supabase.from('of_transacoes')
    .select('id, pluggy_tx_id, pluggy_account_id, data, descricao, valor, tipo, situacao, categoria_id')
    .eq('situacao', 'pendente').order('data', { ascending: false })
  return ((data ?? []) as TransacaoBanco[]).map(t => ({ ...t, valor: Number(t.valor) }))
}

export async function contarPendentes(): Promise<number> {
  const { count } = await supabase.from('of_transacoes').select('id', { count: 'exact', head: true }).eq('situacao', 'pendente')
  return count ?? 0
}

/** Categoria usada da última vez para a mesma descrição (para sugerir). */
export async function sugestoesDeCategoria(): Promise<Map<string, string>> {
  const { data } = await supabase.from('of_transacoes').select('descricao, categoria_id, criado_em')
    .in('situacao', ['importada', 'vinculada']).not('categoria_id', 'is', null).order('criado_em', { ascending: false }).limit(2000)
  const m = new Map<string, string>()
  for (const t of (data ?? []) as { descricao: string; categoria_id: string }[]) {
    const chave = t.descricao.trim().toLowerCase()
    if (!m.has(chave)) m.set(chave, t.categoria_id)
  }
  return m
}

/**
 * Transforma a transação do banco em lançamento do app:
 * - conta bancária: débito vira despesa paga, crédito vira receita recebida;
 * - cartão: débito vira compra no cartão (entra na fatura pela data).
 */
export async function importarTransacao(t: TransacaoBanco, destino: { conta_id: string | null; cartao_id: string | null }, categoriaId: string) {
  const valor = Math.abs(t.valor)
  const ehDebito = t.tipo ? t.tipo === 'DEBIT' : t.valor < 0
  let lancamentoId: string

  if (destino.cartao_id) {
    if (!ehDebito) throw new Error('credito-cartao')
    const ids = await criarCompra({
      descricao: t.descricao, valor, data_compra: t.data, cartao_id: destino.cartao_id,
      categoria_id: categoriaId, observacao: 'Importado do Open Finance', tags: []
    }, { frequencia: 'nenhuma', parcelas: 0, termino: 'nunca', quantidade: 0, dataFim: '' })
    lancamentoId = ids[0]
  } else if (destino.conta_id) {
    const { data, error } = await supabase.from('lancamentos').insert({
      tipo: ehDebito ? 'despesa' : 'receita', descricao: t.descricao, valor,
      data_lancamento: t.data, data_vencimento: t.data, efetivado: true, data_efetivacao: t.data,
      categoria_id: categoriaId, conta_id: destino.conta_id, observacao: 'Importado do Open Finance'
    }).select('id').single()
    if (error || !data) throw error ?? new Error('lancamento')
    lancamentoId = data.id
  } else {
    throw new Error('sem-destino')
  }

  const { error } = await supabase.from('of_transacoes')
    .update({ situacao: 'importada', categoria_id: categoriaId, lancamento_id: lancamentoId }).eq('id', t.id)
  if (error) throw error
}

export async function ignorarTransacoes(ids: string[]) {
  const { error } = await supabase.from('of_transacoes').update({ situacao: 'ignorada' }).in('id', ids)
  if (error) throw error
}

/** Abre o widget da Pluggy (carregado do site oficial) e devolve o id da conexão criada. */
export async function abrirPluggyConnect(connectToken: string): Promise<string | null> {
  type Widget = { init: () => Promise<void> }
  type Construtor = new (opcoes: Record<string, unknown>) => Widget
  const w = window as unknown as { PluggyConnect?: Construtor }
  if (!w.PluggyConnect) {
    await new Promise<void>((ok, falha) => {
      const s = document.createElement('script')
      s.src = 'https://cdn.pluggy.ai/pluggy-connect/v2.7.0/pluggy-connect.js'
      s.onload = () => ok()
      s.onerror = () => falha(new Error('Não foi possível carregar a janela da Pluggy.'))
      document.head.appendChild(s)
    })
  }
  return new Promise((ok, falha) => {
    let resolvido = false
    const widget = new w.PluggyConnect!({
      connectToken,
      includeSandbox: false,
      onSuccess: ({ item }: { item: { id: string } }) => { resolvido = true; ok(item.id) },
      onError: (e: { message?: string }) => { if (!resolvido) { resolvido = true; falha(new Error(e?.message || 'A conexão não foi concluída.')) } },
      onClose: () => { if (!resolvido) { resolvido = true; ok(null) } }
    })
    widget.init().catch(e => falha(e))
  })
}

// ---------------------------------------------------------------------
// Busca automática
// ---------------------------------------------------------------------
export interface Agenda { ativo: boolean; hora: number; ultima_execucao: string | null; ultimo_resultado: string | null }

export async function lerAgenda(): Promise<Agenda | null> {
  const { data, error } = await supabase.from('of_agenda').select('ativo, hora, ultima_execucao, ultimo_resultado').maybeSingle()
  if (error) throw error
  return data as Agenda | null
}

/** Liga/desliga a busca automática e grava o horário no fuso do aparelho. */
export async function salvarAgenda(ativo: boolean, hora: number) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('login')
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo'
  const { error } = await supabase.from('of_agenda')
    .upsert({ usuario_id: user.id, ativo, hora, fuso, alterado_em: new Date().toISOString() }, { onConflict: 'usuario_id' })
  if (error) throw error
}

// ---------------------------------------------------------------------
// Vincular com um lançamento já feito à mão
// ---------------------------------------------------------------------
export interface LancamentoManual {
  id: string; tipo: string; descricao: string; valor: number; data_vencimento: string
  data_lancamento: string | null; efetivado: boolean; conta_id: string | null; cartao_id: string | null
  categoria_id: string | null
}

const somarDias = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10)
}

/** Lançamentos perto das datas das transações que ainda não estão ligados a nenhuma transação do banco. */
export async function lancamentosParaVincular(transacoes: TransacaoBanco[]): Promise<LancamentoManual[]> {
  if (!transacoes.length) return []
  const datas = transacoes.map(t => t.data).sort()
  const [lista, usados] = await Promise.all([
    supabase.from('lancamentos')
      .select('id, tipo, descricao, valor, data_vencimento, data_lancamento, efetivado, conta_id, cartao_id, categoria_id')
      .gte('data_vencimento', somarDias(datas[0], -45)).lte('data_vencimento', somarDias(datas[datas.length - 1], 75))
      .is('pagamento_origem_id', null).limit(3000),
    supabase.from('of_transacoes').select('lancamento_id').not('lancamento_id', 'is', null)
  ])
  const jaLigados = new Set((usados.data ?? []).map(x => x.lancamento_id as string))
  return ((lista.data ?? []) as LancamentoManual[])
    .filter(l => !jaLigados.has(l.id))
    .map(l => ({ ...l, valor: Number(l.valor) }))
}

const diasEntre = (a: string, b: string) =>
  Math.abs(Math.round((new Date(a + 'T12:00:00').getTime() - new Date(b + 'T12:00:00').getTime()) / 86400000))

/** Data que vale para comparar: compra no cartão pela data da compra; o resto pelo vencimento. */
export const dataDoLancamento = (l: LancamentoManual) => (l.tipo === 'despesa_cartao' ? l.data_lancamento ?? l.data_vencimento : l.data_vencimento)

/**
 * Lançamentos que podem ser esta transação, do mais provável ao menos:
 * mesmo tipo, até 45 dias de distância; valor igual primeiro, depois o mais perto.
 */
export function candidatosDe(t: TransacaoBanco, destino: { conta_id: string | null; cartao_id: string | null }, pool: LancamentoManual[]) {
  const valor = Math.abs(t.valor)
  const debito = t.tipo ? t.tipo === 'DEBIT' : t.valor < 0
  return pool
    .filter(l => destino.cartao_id
      ? l.tipo === 'despesa_cartao' && l.cartao_id === destino.cartao_id
      : l.tipo === (debito ? 'despesa' : 'receita'))
    .map(l => ({ l, dias: diasEntre(dataDoLancamento(l), t.data), dif: Math.abs(l.valor - valor) }))
    .filter(x => x.dias <= 45)
    .sort((a, b) =>
      (a.dif < 0.01 ? 0 : 1) - (b.dif < 0.01 ? 0 : 1) ||
      (a.l.conta_id === destino.conta_id ? 0 : 1) - (b.l.conta_id === destino.conta_id ? 0 : 1) ||
      a.dif - b.dif || a.dias - b.dias)
    .slice(0, 20)
}

/** Sugestão automática: valor igual e até 10 dias de distância. */
export function sugestaoDe(t: TransacaoBanco, destino: { conta_id: string | null; cartao_id: string | null }, pool: LancamentoManual[]) {
  const c = candidatosDe(t, destino, pool)[0]
  return c && c.dif < 0.01 && c.dias <= 10 ? c.l : null
}

/**
 * Liga a transação do banco a um lançamento feito à mão e dá baixa nele:
 * - conta: marca como pago/recebido na data do banco, na conta ligada;
 * - cartão: a compra já está na fatura, só fica conferida.
 * Com ajustarValor, o valor do lançamento passa a ser o do banco.
 */
export async function vincularTransacao(
  t: TransacaoBanco, destino: { conta_id: string | null; cartao_id: string | null },
  l: LancamentoManual, ajustarValor: boolean
) {
  const mudancas: Record<string, unknown> = {}
  if (ajustarValor) mudancas.valor = Math.abs(t.valor)
  if (!destino.cartao_id) {
    mudancas.efetivado = true
    mudancas.data_efetivacao = t.data
    if (destino.conta_id) mudancas.conta_id = destino.conta_id
  }
  if (Object.keys(mudancas).length) {
    const { error } = await supabase.from('lancamentos').update(mudancas).eq('id', l.id)
    if (error) throw error
  }
  const { error } = await supabase.from('of_transacoes')
    .update({ situacao: 'vinculada', lancamento_id: l.id, categoria_id: l.categoria_id }).eq('id', t.id)
  if (error) throw error
}
