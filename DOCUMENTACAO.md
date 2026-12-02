# Paga Fácil — Documentação do sistema

**Versão:** 1.0 · **Atualizado em:** 02/12/2026
**Endereço do app:** https://elson-hub.github.io/paga-facil/
**Repositório:** github.com/elson-hub/paga-facil

O Paga Fácil é um sistema de controle financeiro pessoal que funciona no iPhone (instalado na tela de início) e no computador (navegador). Cada pessoa cria a própria conta e só enxerga os próprios dados.

---

## Sumário

1. [Visão geral e tecnologias](#1-visão-geral-e-tecnologias)
2. [Funcionalidades (manual do usuário)](#2-funcionalidades-manual-do-usuário)
3. [Regras de negócio e cálculos](#3-regras-de-negócio-e-cálculos)
4. [Banco de dados (Supabase)](#4-banco-de-dados-supabase)
5. [Estrutura do código](#5-estrutura-do-código)
6. [Rotas (telas) do app](#6-rotas-telas-do-app)
7. [Segurança](#7-segurança)
8. [Open Finance](#8-open-finance)
9. [Publicação e versões](#9-publicação-e-versões)
10. [Problemas conhecidos e soluções](#10-problemas-conhecidos-e-soluções)
11. [Histórico das entregas](#11-histórico-das-entregas)
12. [Próximos passos](#12-próximos-passos)

---

## 1. Visão geral e tecnologias

| Parte | Tecnologia | Para que serve |
|---|---|---|
| Aplicativo | React 18 + TypeScript + Vite | Telas e regras do app |
| Instalação no celular | PWA (vite-plugin-pwa) | Ícone na tela de início, tela cheia, funciona como app |
| Ícones | @tabler/icons-react | Ícones das telas e das categorias |
| Visual | CSS puro com variáveis (`styles.css`) | 4 temas de cor, modo claro/escuro |
| Banco de dados e login | Supabase (Postgres + Auth + Storage) | Dados, login por e-mail, arquivos anexos e fotos |
| Serviço de Open Finance | Supabase Edge Function (Deno) | Fala com a API da Pluggy sem expor segredos |
| Hospedagem | GitHub Pages + GitHub Actions | Publicação automática a cada envio |
| Bancos | Pluggy / Meu Pluggy | Leitura das transações bancárias |

Navegação: `HashRouter` (endereços no formato `.../paga-facil/#/contas`), o que permite rodar no GitHub Pages sem configuração extra.

---

## 2. Funcionalidades (manual do usuário)

### 2.1 Entrada
- **Entrar** com e-mail e senha.
- **Criar conta** com confirmação por e-mail.
- **Esqueci minha senha** → e-mail com link → tela **Nova senha**.

### 2.2 Menu lateral
Fixo no computador e deslizante no celular (botão ☰). No topo fica a foto e o nome do usuário, que levam a Minha conta. No rodapé aparece a versão (ex.: `1.0 021430`).

- **Início**
- **Lançamentos**
- **Cadastros:** Categorias, Contas bancárias, Investimentos, Cartões de crédito, Tags
- **Ferramentas:** Aparência, Backup (em breve), Open Finance
- **Conta:** Minha conta, Sair

### 2.3 Início (Home)
- **Seletor de mês** no topo (‹ Dezembro ›).
- **Régua de saldos:**
  - **Inicial:** saldo no primeiro dia do mês.
  - **Saldo atual:** o inicial mais tudo que já foi pago ou recebido no mês.
  - **Previsto:** o atual mais o que falta receber, menos o que falta pagar e menos as faturas em aberto.
- **Pendentes:** abas Despesas e Receitas com a quantidade e o total pendente do mês, e o botão "Ver … pendentes".
- **Visão geral:**
  - Contas (atual e previsto).
  - **Receitas** e **Despesas** (feito e previsto). Ao tocar, abrem os lançamentos do mês daquele tipo.
  - **Faturas de cartão** (total e em aberto). Ao tocar, abre Cartões.
  - **Transferências entre contas.** Ao tocar, abre os lançamentos do mês.
- **Gráficos:**
  - Rosca **Receitas × despesas**, com a sobra ou a falta do mês.
  - Barras **Por categoria** (despesas ou receitas), somando as subcategorias na categoria principal. Mostra até 7 itens; o resto vai para "Outras".
- **Botão +** com quatro opções: Receita, Despesa, Despesa no cartão e Transferência.

### 2.4 Lançamentos
- Lista do mês agrupada por dia, com o seletor de mês.
- Filtros: **Todos / Receitas / Despesas** e **Todas / Pendentes / Pagas**.
- Totais do filtro: receitas, despesas e saldo.
- O círculo à direita **efetiva** ou desfaz o lançamento (pago/recebido).
- Marcadores: recorrência, anexo e "Atrasada".
- As transferências aparecem no filtro "Todos".

### 2.5 Receita e despesa (formulário)
- **Valor** (campo de dinheiro com o cursor sempre no fim), **Descrição**, **Vencimento**, **Pago/Recebido**.
- **Conta** de onde sai ou para onde entra o dinheiro.
- **Categoria** e **Subcategoria** em dois campos. O botão **+** ao lado de cada um cria uma categoria ou subcategoria nova sem sair do lançamento.
- **Tags** (várias).
- **Repetir:** não repete, semanal, mensal, anual ou **parcelado**.
  - Semanal, mensal e anual terminam: nunca, depois de N vezes ou numa data.
  - Parcelado: informe o **valor total** ou o **valor da parcela** e o número de parcelas.
- **Anexos:** foto da câmera, imagem ou PDF, até 10 MB cada.
- **Ver mais opções:** **Data do lançamento** (permite lançar com data retroativa) e Observação.
- Ao editar ou excluir um lançamento repetido, o app pergunta o escopo: **só este**, **este e os próximos** ou **todos**.

### 2.6 Despesa no cartão
- Valor, descrição, **data da compra**, cartão, categoria, tags e observação.
- Pode ser parcelada (cada parcela cai na fatura seguinte) ou recorrente.
- O app calcula sozinho em qual fatura a compra entra (ver regras em 3.3).

### 2.7 Transferência
- Conta de origem, conta de destino, data, valor e descrição.
- Pagamento de fatura **não** é transferência; ele tem tela própria.

### 2.8 Contas bancárias
- Lista com o saldo atual de cada conta e o total "Saldo em contas". Quando há cheque especial, mostra também o disponível com ele.
- Filtro Ativas / Desativadas.
- **Tocar na conta abre o extrato** (2.9). O lápis no extrato abre a edição.
- **Cadastro:**
  - Descrição.
  - Categoria: Conta corrente, Poupança, Carteira, Investimento ou Outros.
  - Saldo inicial, que pode ser negativo (botão + / −).
  - Cheque especial.
  - **Conta de investimento:** a conta vai para a tela Investimentos e fica fora dos totais.
  - **Não totalizar:** a conta fica fora dos saldos e dos gráficos da Início.
  - Conta ativa.
- Uma conta com movimentos não pode ser excluída, só desativada.
- As contas fora do total mostram a marca "Fora do total" ou "Investimento · fora do total".

### 2.9 Extrato da conta
- Abre nos **últimos 30 dias**. Outros períodos: **7 dias, 30 dias, 90 dias, Este mês** ou **Escolher** (campos De e Até).
- Resumo do período: **saldo anterior, entradas, saídas e saldo final**.
- Movimentos agrupados por dia, do mais recente para o mais antigo, com o **saldo ao fim de cada dia**.
- Entram no extrato: receitas e despesas **efetivadas** (pela data de efetivação), transferências que entram ou saem e pagamentos de fatura feitos pela conta.
- Tocar num movimento abre o lançamento, a transferência ou a fatura.

### 2.10 Investimentos
- Lista as contas marcadas como investimento, com o saldo de cada uma e o **total investido**.
- O botão **+** cadastra uma conta de investimento já com a opção ligada.
- **Aplicar ou resgatar:** faça uma transferência entre a conta corrente e a conta de investimento.

### 2.11 Categorias
- Abas Despesas e Receitas. Cada categoria tem nome, ícone, cor e **várias subcategorias**, cadastradas no mesmo formulário.
- Categorias e subcategorias padrão são criadas junto com a conta do usuário.
- Uma categoria em uso pode ser desativada, mas não excluída.

**Categorias padrão:**
- **Despesas:** Alimentação, Moradia, Transporte, Saúde, Educação, Lazer, Compras, Contas e serviços, Impostos e taxas, Pets, Outros.
- **Receitas:** Salário, Freelance, Investimentos, Presente, Reembolso, Outros.

### 2.12 Cartões de crédito
- **Cadastro:**
  - Nome, bandeira e limite.
  - Conta de pagamento.
  - **Dia de fechamento.**
  - **Vencimento fixo** (dia do mês) ou **variável** (N dias depois do fechamento).
  - Cor e situação (ativo).
- **Tocar no cartão abre a fatura.**

### 2.13 Fatura
- Seletor de mês da fatura, com as datas de fechamento e vencimento, a situação e as compras.
- **Pagar fatura:** conta, data e valor.
  - **Pagamento total:** a fatura fica **paga**.
  - **Pagamento parcial:** a fatura fica **paga em parte**, e o restante entra na fatura seguinte como **"Saldo da fatura anterior"**.
- A lista de pagamentos permite desfazer um pagamento.

### 2.14 Tags
Cadastro de tags (nome e cor), usadas em receitas, despesas e compras no cartão.

### 2.15 Aparência
- **4 temas:** Azul confiança, Verde dinheiro, Roxo moderno, Grafite e laranja.
- **Modo:** claro, escuro ou automático (segue o aparelho).
- A escolha fica salva no perfil e vale em qualquer aparelho.

### 2.16 Minha conta
- **Foto** do usuário: tirar foto ou escolher arquivo.
- Nome e e-mail.
- **Trocar senha.**
- **Segurança:** bloqueio com **Face ID / Touch ID / biometria** do aparelho.
  - A biometria é pedida ao abrir o app e ao voltar depois de 1 minuto fora dele.
  - A opção vale só para o aparelho onde foi ligada.
  - "Entrar com senha" é a alternativa.
- **Sair.**
- **Redefinir configurações de fábrica:** é preciso digitar **APAGAR**.
  - Apaga todos os lançamentos, contas, cartões, faturas, tags e anexos.
  - As categorias voltam às padrão.
  - O login e o perfil continuam.
- **Sobre o app:** versão e data da publicação.

### 2.17 Open Finance
Veja a seção 8 e o arquivo `GUIA-OPEN-FINANCE.md`.

---

## 3. Regras de negócio e cálculos

### 3.1 Saldo da conta
```
saldo atual = saldo inicial
            + receitas efetivadas − despesas efetivadas
            + transferências recebidas − transferências enviadas
            − pagamentos de fatura feitos pela conta
```
Compras no cartão **não** mexem no saldo da conta. O que mexe é o **pagamento da fatura**.

### 3.2 Início
- **Receitas e despesas** contam no mês do **vencimento**, pagas ou não.
- O **saldo** usa a **data de efetivação** (o dia em que foi pago ou recebido).
- **Compras no cartão** contam no **mês em que a fatura fecha**. Exemplo: com fechamento no dia 5, uma compra em 20/11 entra na fatura que fecha em 05/12 e aparece em **dezembro**.
- **Faturas em aberto** (nem pagas, nem pagas em parte) são descontadas do **Previsto**.
- Contas **"Não totalizar"** e **de investimento** ficam fora de tudo na Início: saldos, receitas, despesas e gráficos.
  - Uma transferência entre uma conta que soma e outra que não soma **muda o saldo**. Exemplo: aplicar R$ 1.000 no investimento tira R$ 1.000 do saldo da Início.
  - Uma transferência entre duas contas que somam não altera o total.
- Nos gráficos, a linha "Saldo da fatura anterior" fica de fora, para não contar o mesmo gasto duas vezes.

### 3.3 Fatura do cartão
- A compra feita **até o dia do fechamento (inclusive)** entra na fatura que fecha naquele mês. Depois do fechamento, entra na fatura do mês seguinte.
- O **mês de referência** da fatura é o mês do **fechamento**.
- **Vencimento fixo:** o dia escolhido, no mês seguinte ao fechamento quando o dia de vencimento é menor ou igual ao de fechamento.
- **Vencimento variável:** fechamento mais N dias.
- **Parcelas:** cada parcela entra numa fatura seguinte. Quando o mês é mais curto, o dia é ajustado para o último dia do mês.
- **Situações:** aberta, fechada, paga, paga_parcial.

### 3.4 Recorrências
- **Tipos:** semanal, mensal, anual e parcelado (de 2 a 120 parcelas).
- Para recorrências sem fim, o app gera os lançamentos até **12 meses à frente** e vai completando sozinho (`estenderRecorrencias`, chamada ao abrir a Início e os Lançamentos).
- Mudanças e exclusões podem valer para só este, este e os próximos, ou todos.

### 3.5 Pagamento parcial de fatura
O restante cria, na fatura seguinte, um lançamento "Saldo da fatura anterior" ligado ao pagamento (`pagamento_origem_id`). Ao desfazer o pagamento, esse lançamento é apagado junto.

---

## 4. Banco de dados (Supabase)

### 4.1 Arquivos SQL (rodar na ordem, uma vez cada)
Todos ficam na pasta `supabase/`. Para rodar: Supabase → **SQL Editor** → New query → colar o arquivo → **Run**.

| Arquivo | O que faz |
|---|---|
| `000_limpar.sql` | Apaga tudo (só para recomeçar do zero) |
| `001_banco_inicial.sql` | Tabelas, segurança por usuário (RLS), categorias padrão e criação do perfil no cadastro |
| `002_contas.sql` | Conta: `nome` → `descricao`, cheque especial, categoria "outros" |
| `003_subcategorias_padrao.sql` | Subcategorias padrão |
| `004_data_lancamento.sql` | Campo `data_lancamento` (lançamento retroativo) |
| `005_anexos.sql` | Pasta privada `anexos` (até 10 MB) e tabela `lancamento_anexos` |
| `006_pagamento_fatura.sql` | `pagamento_origem_id` (saldo que passa para a próxima fatura) |
| `007_redefinir_conta.sql` | Funções `criar_categorias_padrao` e `redefinir_conta` |
| `008_foto_perfil.sql` | `perfis.foto` |
| `009_open_finance.sql` | Tabelas e funções do Open Finance |
| `010_contas_totalizar_investimento.sql` | `contas.nao_totalizar` e `contas.investimento` |

### 4.2 Tabelas

| Tabela | Campos principais |
|---|---|
| `perfis` | id (= usuário), nome, tema, modo_cor, foto |
| `contas` | descricao, tipo (corrente/poupanca/carteira/investimento/outros), saldo_inicial, limite_cheque_especial, ativa, **nao_totalizar**, **investimento** |
| `cartoes` | nome, bandeira, limite, conta_pagamento_id, dia_fechamento, tipo_vencimento (fixo/variavel), dia_vencimento, dias_apos_fechamento, cor, ativo |
| `categorias` | nome, tipo (receita/despesa), icone, cor, categoria_pai_id (subcategoria), ativa |
| `tags` | nome, cor |
| `recorrencias` | frequencia, total_parcelas, data_inicio, data_fim, quantidade |
| `faturas` | cartao_id, mes_referencia (dia 1 do mês do fechamento), data_fechamento, data_vencimento, valor_total, valor_pago, situacao |
| `lancamentos` | tipo (receita/despesa/despesa_cartao), descricao, valor, data_vencimento, data_lancamento, efetivado, data_efetivacao, categoria_id, conta_id **ou** cartao_id, fatura_id, recorrencia_id, parcela_numero, observacao, pagamento_origem_id |
| `lancamento_tags` | lancamento_id, tag_id |
| `lancamento_anexos` | lancamento_id, caminho, nome, tipo, tamanho |
| `transferencias` | conta_origem_id, conta_destino_id, data, valor, descricao |
| `pagamentos_fatura` | fatura_id, conta_id, data, valor |
| `of_credenciais` | client_id, client_secret (o app não consegue ler) |
| `of_conexoes` | item_id, instituicao, situacao |
| `of_contas` | pluggy_account_id, nome, tipo, saldo, conta_id / cartao_id (ligação), ultima_sincronizacao |
| `of_transacoes` | pluggy_tx_id, data, descricao, valor, tipo, situacao (pendente/importada/ignorada), categoria_id, lancamento_id |

Todas as tabelas têm `usuario_id`, preenchido sozinho com o usuário logado (`auth.uid()`), além de `criado_em` e `alterado_em`. O `alterado_em` é atualizado sozinho por gatilho.

### 4.3 Funções do banco (RPC)
- `criar_categorias_padrao`, `criar_subcategorias_padrao` e `ao_criar_usuario`: rodam no cadastro do usuário.
- `redefinir_conta()`: configurações de fábrica.
- `salvar_credenciais_open_finance`, `remover_credenciais_open_finance` e `status_open_finance`.

### 4.4 Arquivos (Storage)
- Pasta `anexos`, privada. Cada usuário só acessa `anexos/<id do usuário>/...`.
- Os anexos dos lançamentos e as fotos de perfil ficam nela.

---

## 5. Estrutura do código

```
paga-facil/
├─ .github/workflows/publicar.yml   publicação automática no GitHub Pages
├─ public/                          ícones do app (PWA)
├─ supabase/                        scripts SQL (000 a 010)
│  └─ functions/open-finance/       serviço de Open Finance (Edge Function)
├─ src/
│  ├─ main.tsx, App.tsx             início do app, rotas e bloqueio por Face ID
│  ├─ styles.css                    todo o visual
│  ├─ versao.ts, globais.d.ts       versão e carimbo da publicação
│  ├─ lib/                          regras e acesso ao banco
│  ├─ componentes/                  peças reutilizáveis de tela
│  └─ paginas/                      telas
├─ vite.config.ts                   configuração do build, PWA e carimbo da versão
├─ LEIA-ME.md                       primeira instalação
├─ GUIA-OPEN-FINANCE.md             configuração do Open Finance
└─ DOCUMENTACAO.md                  este documento
```

### 5.1 `src/lib` (regras)
| Arquivo | Responsabilidade |
|---|---|
| `supabase.ts` | Conexão com o Supabase (URL e chave pública) |
| `auth.tsx` | Sessão, perfil, foto, recuperação de senha |
| `temas.ts` | Os 4 temas e o modo claro/escuro |
| `formato.ts` | `reais()`, nome do mês, somar meses |
| `datas.ts` | Datas `AAAA-MM-DD`, "Hoje/Ontem", formato brasileiro |
| `contas.ts` | Contas com saldo atual, conta em uso, contas fora dos totais |
| `categorias.tsx` | Ícones, cores, lista de categorias com subcategorias |
| `cartoes.ts` | Fatura de uma data, lista de cartões |
| `lancamentos.ts` | Criar, alterar e excluir (com escopo), efetivar, recorrências |
| `compras.ts` | Compras no cartão, fatura da compra, parcelas, compras por mês de fechamento |
| `pagamentos.ts` | Pagar e desfazer pagamento de fatura |
| `transferencias.ts` | Transferências |
| `anexos.ts`, `foto.ts` | Envio de arquivos e da foto |
| `bloqueio.ts` | Face ID (WebAuthn) por aparelho |
| `redefinir.ts` | Configurações de fábrica |
| `openFinance.ts` | Chamadas ao serviço de Open Finance e importação |

### 5.2 `src/componentes`
`Layout` (menu), `Topo` (cabeçalho), `BotaoMais`, `CampoValor`, `CamposCategoria`, `SeletorTags`, `Folha` (painel que sobe), `EscolhaEscopo`, `Anexos`, `Avatar`, `TelaBloqueio`, `GraficosHome`.

### 5.3 `src/paginas`
`Entrada`, `Home`, `Lancamentos`, `LancamentoForm`, `CompraCartaoForm`, `TransferenciaForm`, `Contas`, `ContaForm`, `ExtratoConta`, `Investimentos`, `Categorias`, `CategoriaForm`, `Cartoes`, `CartaoForm`, `Fatura`, `Tags`, `Aparencia`, `MinhaConta`, `OpenFinance`, `RevisaoOpenFinance`, `EmBreve`.

---

## 6. Rotas (telas) do app

| Endereço (`#/...`) | Tela |
|---|---|
| `/` | Início |
| `/lancamentos?mes=AAAA-MM&tipo=&situacao=` | Lançamentos do mês |
| `/lancamentos/:id` | Editar receita/despesa |
| `/novo/receita`, `/novo/despesa` | Nova receita / despesa |
| `/novo/despesa-cartao`, `/compras/:id` | Nova / editar compra no cartão |
| `/novo/transferencia`, `/transferencias/:id` | Nova / editar transferência |
| `/contas`, `/contas/nova`, `/contas/:id` | Contas, nova conta, editar conta |
| `/contas/:id/extrato?p=7\|30\|90\|mes\|outro&de=&ate=` | Extrato da conta |
| `/investimentos` | Investimentos |
| `/categorias`, `/categorias/nova`, `/categorias/:id` | Categorias |
| `/cartoes`, `/cartoes/novo`, `/cartoes/:id` | Cartões |
| `/cartoes/:id/fatura?mes=AAAA-MM` | Fatura |
| `/tags` | Tags |
| `/aparencia` | Aparência |
| `/open-finance`, `/open-finance/revisar` | Open Finance e revisão |
| `/minha-conta` | Minha conta |
| `/backup` | Em breve |

---

## 7. Segurança

- **Dados por usuário:** todas as tabelas têm RLS com a regra "dados próprios" (`usuario_id = auth.uid()`). Ninguém lê os dados de outra pessoa.
- **Chaves:**
  - O app usa só a **chave pública** do Supabase (publishable).
  - A chave de serviço (service_role) **nunca** vai no app nem no chat. Ela é usada apenas dentro da Edge Function, onde o Supabase a fornece sozinho.
- **Open Finance:** cada usuário cadastra o próprio Client ID e Client Secret da Pluggy. O secret é gravado numa tabela que o app **não consegue ler**; só o serviço open-finance usa.
- **Arquivos:** a pasta `anexos` é privada e separada por usuário.
- **Face ID:** usa a biometria do próprio aparelho (WebAuthn). Nenhum dado biométrico sai do aparelho.

---

## 8. Open Finance

Como funciona: Pluggy / Meu Pluggy → serviço `open-finance` (Edge Function) → tabelas `of_*` → revisão no app → lançamentos.

1. **Credenciais:** cada pessoa cria uma aplicação em dashboard.pluggy.ai, com o conector MeuPluggy, e cola o Client ID e o Client Secret em **Open Finance → Credenciais**.
2. **Conectar:** o botão "Conectar pelo Meu Pluggy" abre a janela oficial da Pluggy.
3. **Ligar contas:** cada conta ou cartão do banco é ligado a uma conta ou cartão do app.
4. **Buscar transações:**
   - Dá para escolher a **data inicial** (até 90 dias atrás).
   - Sem data escolhida: na primeira busca vêm 90 dias; depois, os últimos 7 dias desde a última busca. O app nunca duplica.
5. **Revisar:**
   - Para cada transação: escolher a categoria e **Lançar**, ou **Ignorar**.
   - O app sugere a categoria usada antes para a mesma descrição.
   - Débito na conta vira despesa paga. Crédito na conta vira receita recebida. Débito no cartão vira compra na fatura certa.
   - Créditos no cartão (pagamento ou estorno) são só para ignorar.

**Ações do serviço:** `testar`, `connect-token`, `registrar-item`, `atualizar-contas`, `sincronizar` (com `desde`), `remover-item`.
Toda resposta traz `servico: 'paga-facil-open-finance'`. Assim o app reconhece quando o código publicado no Supabase não é o do Paga Fácil.

Passo a passo completo: `GUIA-OPEN-FINANCE.md`.

---

## 9. Publicação e versões

### 9.1 Como publicar uma atualização
1. Quando houver SQL novo, **rode o SQL antes** no Supabase.
2. No GitHub (repositório `paga-facil`), em **Add file → Upload files**, arraste a **pasta `src` inteira**.
   - Não arraste só o conteúdo dela, senão os arquivos caem na raiz.
   - Nunca envie a pasta `node_modules`.
3. Clique em **Commit changes**. A publicação roda sozinha em **Actions** (cerca de 2 minutos).
4. Quando o serviço open-finance mudar: Supabase → **Edge Functions → open-finance**, troque o código pelo do arquivo `supabase/functions/open-finance/index.ts` e clique em **Deploy**.

### 9.2 Versão
- Formato **`1.0 DDHHmm`**, onde DDHHmm é o dia, a hora e o minuto da publicação, no horário de Cuiabá. Exemplo: `1.0 021430` é a versão 1.0 publicada no dia 02, às 14:30.
- O número `1.0` é alterado à mão em `src/versao.ts`. O carimbo é gerado sozinho pelo `vite.config.ts` na hora da publicação.
- A versão aparece no rodapé do menu e em Minha conta → Sobre o app.

### 9.3 Supabase — configuração de login
- **Authentication → URL Configuration:**
  - **Site URL:** `https://elson-hub.github.io/paga-facil/`
  - **Redirect URLs:** o mesmo endereço.

### 9.4 iPhone
Abra o endereço no **Safari** → Compartilhar → **Adicionar à Tela de Início**. O Face ID funciona no app instalado (iOS 16 ou mais novo).

---

## 10. Problemas conhecidos e soluções

| Sintoma | Causa | Solução |
|---|---|---|
| "relação perfis já existe" ao rodar SQL | Script rodado duas vezes, ou página traduzida pelo Chrome | Desligar a tradução; para recomeçar, rodar `000_limpar.sql` e depois os scripts na ordem |
| Link de confirmação abre endereço errado / `otp_expired` | Site URL errada no Supabase | Corrigir as URLs (9.3), excluir o usuário e cadastrar de novo |
| Publicação falha em Actions | Arquivo fora do lugar ou erro de tipo | Ver o erro em Actions; conferir se `src` foi enviada como pasta |
| Arquivos caíram na raiz do repositório | Foi arrastado o conteúdo de `src`, não a pasta | Apagar os soltos na raiz e enviar a pasta `src` |
| "Expected prop connectToken to be defined" | Edge Function com o código de exemplo do Supabase | Colar `supabase/functions/open-finance/index.ts` e clicar em Deploy |
| Tela de Contas com erro após publicar | SQL 010 não rodado | Rodar `010_contas_totalizar_investimento.sql` |
| `git` não reconhecido | Git não instalado | Usar o envio pelo site do GitHub (9.1) |

---

## 11. Histórico das entregas

1. **Base:** login, cadastro, recuperação de senha, menu, Início, Aparência (4 temas e claro/escuro/auto), Minha conta.
2. **Contas bancárias:** descrição, categoria, saldo inicial (pode ser negativo) e cheque especial.
3. **Categorias** com várias subcategorias no mesmo formulário, e subcategorias padrão.
4. **Cartões de crédito** (fechamento, vencimento fixo ou variável) e **Tags**.
5. **Receitas e despesas:** valor, categoria e subcategoria, recorrência, parcelado por total ou por parcela, vencimento, data do lançamento.
6. **Anexos** (foto/PDF) e "Ver mais opções".
7. **Despesa no cartão** e tela da **Fatura**.
8. **Pagamento de fatura** (total ou parcial, com o saldo levado à fatura seguinte).
9. **Transferências** entre contas.
10. **Gráficos** na Início.
11. **Bloqueio por Face ID.**
12. **Redefinir configurações de fábrica.**
13. **Foto do usuário.**
14. **Criar categoria e subcategoria dentro do lançamento.**
15. **Versões** `1.0 DDHHmm`.
16. **Open Finance** (Meu Pluggy), com credenciais por usuário e data inicial da busca.
17. **Extrato da conta** (30 dias e período à escolha) e **cartão no mês do fechamento**.
18. **Não totalizar**, **Conta de investimento** e tela **Investimentos**.
19. **Início:** Receitas e Despesas abrem os lançamentos do mês.

---

## 12. Próximos passos

- **Backup:** exportar e importar os dados (hoje aparece como "em breve").
- Confirmar o Open Finance de ponta a ponta, com a Edge Function publicada e os testes com banco real.
- Ideias para o futuro:
  - Orçamento por categoria.
  - Relatórios por período.
  - Rendimento dos investimentos.
  - Filtro por tag.
