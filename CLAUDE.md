# CLAUDE.md

Memória do projeto entre sessões. Leia antes de qualquer mudança e mantenha atualizado quando uma decisão nova for tomada.

## Visão do produto

App de finanças pessoais em **monorepo**: a API (Django) fica na raiz e o frontend (PWA em React para o iPhone) fica em `frontend/`. Veja a seção [Frontend](#frontend-frontend).

- O usuário cadastra receitas e contas fixas do mês e lança gastos.
- As transações viriam automaticamente do banco via **Meu Pluggy** (API da Pluggy, Open Finance Brasil), app `bancos`. **Hoje a integração está desligada no produto:** o dono não conseguiu conectar o banco e lança tudo manualmente. O código do backend da Pluggy fica (não remover). O frontend não tem tela de conexão bancária e ignora os campos da Pluggy.
- Dashboard: saldo atual, saldo previsto no fim do mês, receitas × despesas, gastos por categoria, próximas contas, orçamentos e evolução de 6 meses.
- No início há um único usuário (o dono). Depois entram amigos e familiares, cada um vendo **somente os próprios dados**. Cadastro **apenas por convite**.

## REGRAS PERMANENTES

1. **Todo dado financeiro pertence a um usuário.** Todo model de domínio tem `usuario` (FK para `settings.AUTH_USER_MODEL`), e toda queryset de API é filtrada pelo usuário autenticado (`request.user`). **Nunca confiar em `usuario` vindo do request body**: ele é sempre definido no servidor (`serializer.save(usuario=request.user)`) e não é campo gravável no serializer.
2. **Valores monetários são inteiros em centavos** (`BigIntegerField`). Nunca `float`, nem `DecimalField` para dinheiro.
3. **Segredos só por variável de ambiente.** Nada de chave, senha ou token no código, nos testes de integração ou nos commits. `.env` nunca é commitado.
4. **Toda funcionalidade nova vem com testes**, incluindo um teste que prova que um usuário **não acessa dados de outro** (listar, detalhar, editar e apagar recurso alheio → 404).
5. **Código, nomes de models e campos em português sem acentos** (ex.: `transacao`, `categoria`, `valor_centavos`). Mensagens de commit no padrão **Conventional Commits em português** (ex.: `feat(transacoes): adiciona lancamento manual`).
6. **Merge e deploy:**
   - **Checks e merge em comandos separados.** Nunca encadeie a conferência dos checks e o merge no mesmo comando (nada de `gh pr checks --watch && gh pr merge`). Rode `gh pr checks N --watch`, leia o resultado e só então faça o merge, num comando à parte.
   - **Check falhou: pare.** Mostre o log ao dono, mesmo que pareça falha de infraestrutura (ex.: erro de rede ao baixar uma imagem). Se parecer flaky, proponha `gh run rerun --failed` e espere a aprovação.
   - **Versão da API × versão do frontend.** A da API sai em `/api/health/` (campo `versao`). O frontend tem o próprio `/versao.json`, que só muda quando `frontend/` muda. Não confunda os dois ao conferir o deploy.
7. **Dados sempre frescos depois de uma escrita.** Toda escrita do app invalida e refaz os dados num ponto só (o `MutationCache` de `frontend/src/lib/queryClient.ts`); nenhuma mutação invalida por conta própria. Nenhuma resposta de `/api/` é cacheada: nem pelo service worker (sem `runtimeCaching`), nem pelo navegador ou por proxies (`Cache-Control: no-store` no backend). Detalhes na seção do frontend, em "Dados e cache".
8. **"Quanto posso gastar" tem definições fixas** (seção "Disponível" do domínio): saldo atual, comprometido, disponível, a receber e fim do mês projetado, com as invariantes que viram testes. Mudou o cálculo? As invariantes continuam valendo (`apps/dashboard/tests/test_posicao.py`).

## Stack e decisões já tomadas

- **Python 3.12**, **Django 5.2 LTS**, **Django REST Framework**. Dependências com **uv** (`pyproject.toml` + `uv.lock`; `uv add <pacote>`, nunca pip).
- **Configuração** por variáveis de ambiente com `django-environ`. O `.env.example` documenta todas; toda variável nova entra nele e no README.
- **Settings** em `config/settings/`: `base.py`, `dev.py`, `prod.py` e `test.py`. O `manage.py` usa `dev` por padrão; a imagem Docker usa `prod`.
- **Banco:** Postgres 17. Em dev roda no docker-compose (`POSTGRES_VERSION`); em produção é o Postgres do Supabase em **São Paulo (`sa-east-1`)**, perto da VPS, **só como Postgres** (sem Supabase Auth, Storage nem supabase-py). A troca de projeto ou região segue `docs/migracao-banco-sp.md`, com `scripts/migrar_banco.sh`:
  - copia o `public` (sem owner e sem privilégios, numa transação) e aborta se o destino não estiver vazio;
  - ajusta as sequences, revoga `anon`/`authenticated` e confere RLS, permissões e contagens;
  - as URLs nunca são impressas nem vão para a linha de comando (o script passa `PG*` ao container pelo nome);
  - o teste local é `scripts/testar_migracao_local.sh`. A conexão é pelo **Session pooler** (porta 5432, `sslmode=require`). Se um dia usarmos o Transaction pooler (6543): `DB_DISABLE_SERVER_SIDE_CURSORS=True` e `DB_CONN_MAX_AGE=0`. Driver: psycopg 3.
- **Usuário customizado** `accounts.Usuario`: login por e-mail, sem username, UUID como PK. O e-mail é normalizado para minúsculas.
- **PKs:** todos os models herdam de `apps.core.models.ModeloBase` (UUID, `criado_em`, `atualizado_em`).
- **Autenticação:** JWT com `djangorestframework-simplejwt`. O access é curto (15 min) e o refresh dura 7 dias, com **rotação e blacklist**. A emissão de tokens é centralizada em `apps.accounts.services.gerar_tokens`.
  - *Melhoria futura:* hoje o refresh vai no corpo da resposta. Avaliar movê-lo para um cookie `HttpOnly; Secure; SameSite` (o access continua no header).
  - *Passkeys/WebAuthn (fase futura):* criar o model `CredencialPasskey` (FK `usuario`, `credential_id`, `public_key`, `sign_count`, `transports`, `criado_em`, `ultimo_uso_em`) e endpoints `auth/passkey/registro/{opcoes,verificar}` e `auth/passkey/login/{opcoes,verificar}`. O login por passkey deve chamar `gerar_tokens` e não duplicar a lógica. O model `Usuario` não precisa mudar.
- **Cadastro por convite:** o model `Convite` tem `codigo` único gerado com `secrets`, `email` opcional, `criado_por`, `usado_por`, `expira_em` (padrão 7 dias) e `usado_em`. O registro consome o convite numa transação com `select_for_update`. Convites são gerados pelo admin ou com `manage.py criar_convite`.
- **Rotas:** tudo sob `/api/v1/` (registrado em `config/api_v1.py`), exceto `/api/health/`, `/api/schema/`, `/api/docs/` e `/admin/`.
- **OpenAPI** com `drf-spectacular`. O Swagger em `/api/docs/` fica aberto em DEBUG; fora dele exige login (sessão do admin ou Bearer). O schema precisa passar em `spectacular --validate --fail-on-warn` (há um teste para isso), então use `@extend_schema` em `APIView`.
- **Throttling:** `ScopedRateThrottle` nos escopos `login` e `registro`. O cache é `DatabaseCache` (tabela `django_cache`, criada por `createcachetable` no entrypoint e no `make setup`). Continua assim na fase da Pluggy (a fila usa o Postgres); Redis só se o volume pedir.
- **Fila de tarefas:** **django-q2 com o Postgres como broker** (`Q_CLUSTER` em `base.py`: 1 worker, polling de 5 s). O worker é um segundo serviço no Easypanel com a mesma imagem, comando `python manage.py qcluster` e `RODAR_MIGRATIONS=false`. São ~4 conexões do worker + até 8 da API (2 workers × 4 threads). Enfileire só por `apps.bancos.tarefas.enfileirar_*` (publica com `on_commit`). Os agendamentos diários são criados pelas migrations `bancos.0002` (Pluggy, 4h) e `financas.0008` (preparo dos meses, 3h); `manage.py agendar_sincronizacao` recria os dois.
- **CORS:** `django-cors-headers`, com origens via `CORS_ALLOWED_ORIGINS` e sem credenciais (o JWT vai no header). Em produção o PWA está na **mesma origem** da API (o nginx do frontend faz o proxy), então o CORS fica vazio; em dev, o proxy do Vite também evita o CORS.
- **Produção:** Easypanel na VPS, build pelo `Dockerfile` (multi-stage, não root, porta 8000) e gunicorn configurado em `config/gunicorn.conf.py` via env. O TLS fica no Traefik do Easypanel (`SECURE_PROXY_SSL_HEADER`). A API é acessada **só pelo nginx do frontend** (mesma origem, `https://app...`): `DRF_NUM_PROXIES=2` (Traefik + nginx), `DJANGO_ALLOWED_HOSTS`/`DJANGO_CSRF_TRUSTED_ORIGINS`/`API_URL_PUBLICA` com o domínio do app, e **o serviço da API sem domínio público** (acessada direto, o cliente falsificaria o IP do throttling). Logs em JSON no stdout. O entrypoint roda `migrate` e `createcachetable` (desligável com `RODAR_MIGRATIONS=false`).
- **Deploy (CD):** só via merge na `main` com o CI verde. O job `deploy` em `.github/workflows/ci.yml` (`needs: [mudancas, lint, test, docker, api-schema]`, só em push na `main` com mudança no backend, `environment: production`, `concurrency: deploy-production`) chama o webhook do Easypanel (segredo `EASYPANEL_DEPLOY_WEBHOOK`) e espera o `/api/health/` (`${vars.FRONTEND_URL}/api/health/`, pelo nginx do app; `vars.HEALTHCHECK_URL` é o fallback sem `FRONTEND_URL`) responder `versao` igual ao SHA do commit, por até 10 min. **Só depois disso** (a API nova já migrou o banco), chama o webhook do worker (`EASYPANEL_WORKER_DEPLOY_WEBHOOK`). O worker é sempre atualizado depois da API. Sem o segredo, o passo é pulado com aviso. O worker não tem health HTTP: o job só registra o disparo. O CI é **filtrado por caminho** (job `mudancas`, `dorny/paths-filter`): o `deploy` da API só roda se o backend mudou, e o `deploy-frontend` só se `frontend/` mudou (detalhes na seção do frontend). O Auto Deploy do Easypanel fica desligado em todos os serviços. **Nunca dispare os webhooks (API, worker e frontend) pelo código, por scripts ou manualmente pelo agente, e nunca imprima as URLs.** A `versao` vem de `GIT_SHA`, que o Easypanel passa como build arg e o `Dockerfile` grava em `ENV`; não mova o `ARG GIT_SHA` para antes das camadas cacheadas.
- **Desempenho (decisões do PR `fix/desempenho`):**
  - Com o banco longe (Supabase), o custo é o **número de idas e voltas**, não o tamanho do resultado. Junte agregações com `aggregate(... filter=Q(...))` e evite escrever em GET.
  - `apps.core.middleware.TempoRequisicaoMiddleware` (primeiro da lista) devolve `Server-Timing` (total, banco e número de queries) e loga como "Requisição lenta" o que passar de `LOG_REQUISICAO_LENTA_MS` (500), com a **rota do resolver** (sem ids, query string ou segredo do webhook) e nenhum dado do usuário.
  - `manage.py diagnosticar_latencia`: conexão nova, `SELECT 1` 10x, reuso de conexão (`pg_backend_pid`), só a região do host e o custo dos endpoints do primeiro usuário, sem dados.
  - `apps/core/tests/test_desempenho.py` fixa o máximo de queries por endpoint (resumo ≤ 11, sem contar a do JWT) e testa que o segundo GET não escreve. Subiu o número? Justifique ou otimize.
  - **Refresh enxuto:** `/auth/refresh/` usa `accounts.services.renovar_tokens`: 3 queries (SELECT do emitido com usuário e blacklist; `INSERT ... ON CONFLICT DO NOTHING RETURNING` na blacklist, que garante o uso único mesmo com duas renovações simultâneas; INSERT do novo). Rotação e blacklist continuam. `last_login` só muda no login.
  - **Gunicorn em produção:** `GUNICORN_WORKERS=2` e `GUNICORN_THREADS=4` (gthread). São até 8 conexões da API + ~4 do worker + 1 do console, dentro do Pool Size do Session pooler (o que limita no modo sessão; ~15 no plano gratuito, conferir no painel).
- **Sem cache na API:** `apps.core.middleware.SemCacheNaApiMiddleware` (logo depois do `TempoRequisicaoMiddleware`) aplica `add_never_cache_headers` (`no-store, no-cache, must-revalidate, private, max-age=0` e `Expires`) a toda resposta de `/api/`, de qualquer método ou status. Fora de `/api/`, nada muda. Há teste em `apps/core/tests/test_middleware.py`.
- **Fuso e idioma:** `TIME_ZONE="America/Sao_Paulo"`, `USE_TZ=True`, `LANGUAGE_CODE="pt-br"`. Datas são gravadas em UTC; para "mês corrente" use `timezone.localdate()`.

## Domínio financeiro (decisões)

- **Mês de referência** é sempre uma `date` no dia 1. A API recebe `?mes=AAAA-MM`. Os utilitários ficam em `apps/financas/datas.py`. Vencimento no dia 31 em mês curto cai no último dia do mês.
- **Categoria:** no máximo 2 níveis, e a subcategoria tem o mesmo `tipo` da pai. Única por `(usuario, nome, categoria_pai)` com `nulls_distinct=False`. Por isso a receita padrão "Outros" se chama **"Outras receitas"** (já existe "Outros" de gasto). As categorias padrão são criadas pelo sinal `accounts.signals.usuario_registrado`, enviado pelo registro por convite; o `accounts` não importa o `financas`.
- **Conta:** com `pluggy_account_id` vazio (`""`) é manual. Os ids da Pluggy (`conexao_pluggy_id`, `pluggy_account_id`, `pluggy_transaction_id`) são texto (`CharField(max_length=64, blank=True, default="")`), porque o formato é de terceiros. `""` significa "sem Pluggy", e a unicidade é condicional (`condition=~Q(campo="")`). Não use `null` em `CharField`. Conta com transações não é apagada sozinha (`RESTRICT`, o mesmo de `Recorrencia.categoria`): desative. Use `RESTRICT` em vez de `PROTECT` em FKs de domínio, para não bloquear a exclusão do usuário inteiro.
- **Saldo (âncora, sem saldo armazenado nas contas manuais):** `services/saldos.py`.
  - **Âncora com data (PR `feat/disponivel`):** `data_ancora` = D quer dizer que `saldo_inicial_centavos` é o saldo no **início do dia D**. Lançamentos com `data < D` já estão absorvidos na âncora e não entram; os de `data >= D` entram, inclusive os do próprio dia D criados depois do ajuste. Saldo em X = âncora − efeito(data < D) + efeito(data ≤ X): um retroativo muda só o passado, nunca o saldo de hoje.
  - **Sem `data_ancora`** (contas antigas): a âncora é o saldo "antes de todas as transações cadastradas". Saldo em X = âncora + efeito(data ≤ X). Contam as ignoradas, não contam as partes de divisão. Os serviços de transação **não** mexem em saldo.
  - **Criar conta** ancora no início do dia da criação (o saldo informado é o de hoje). **"Ajustar saldo"** (`POST /contas/{id}/ajustar-saldo/`, `saldos.ajustar_saldo`): `data_ancora` = hoje (São Paulo) e âncora = saldo informado − efeito dos lançamentos de hoje já existentes, para o saldo atual ficar igual ao informado. Nada é apagado e o ajuste vai para `AjusteSaldo` (data, saldo antes e depois, âncora antes; `GET /contas/{id}/ajustes/`). Conta da Pluggy não ajusta (400).
  - **O PATCH da conta não muda o saldo:** `saldo_centavos` igual ao atual é aceito e ignorado (clientes antigos mandam sempre); diferente dá 400 ("use Ajustar saldo"). O formulário de edição não manda o saldo.
  - **A causa do R$ 0,05:** com a âncora sem data, um saldo informado e depois lançamentos retroativos (já contidos nele) contavam duas vezes.
  - Conta da Pluggy: `saldo_centavos` é o saldo de hoje vindo do banco. Para outras datas, a âncora equivalente é esse saldo menos as transações até hoje. Em conta manual, a coluna `saldo_centavos` não é mais usada.
  - Na API, `saldo_centavos` é o **saldo de hoje**, anotado por `com_saldo` na mesma query. Informar o saldo de uma conta manual ajusta a âncora (`definir_saldo_hoje`). A migration `financas.0010` criou as âncoras sem mudar o saldo de hoje, a não ser pelas transações de data futura, que saíram dele.
- **Transação agendada:** é a que tem `data > hoje`. O campo `agendada` sai na API, e o frontend mostra o selo. Ela entra na projeção, mas só mexe no saldo quando a data chega (sem job). Uma ocorrência quitada por uma transação agendada aparece com o status calculado `agendada`. Ao criar ou editar uma transação, os meses do atual em diante a ±5 dias são preparados antes do casamento, para uma agendada quitar a ocorrência em vez de contar duas vezes.
- **Transferência entre contas próprias ("Pagar fatura"):** `POST /transferencias/` e `services/transferencias.py`.
  - Cria a saída na origem e a entrada no destino, as duas `ignorada=True`, sem categoria e com o mesmo `transferencia` (UUID).
  - Valor e data valem para as duas pernas, e apagar uma apaga a outra. Tipo, categoria e `ignorada` ficam travados, e a transferência não pode ser dividida.
  - A origem não pode ser cartão.
  - Pagar a fatura é uma transferência para o cartão. Com data futura, as duas pernas ficam agendadas.
- **Cartão:** `dia_fechamento` e `dia_vencimento`, opcionais e só para cartão (os dois juntos, de 1 a 31). A fatura que vence em V fecha no dia de fechamento do mesmo mês, se o fechamento for antes do vencimento, ou do mês anterior. Sem os dias, vale o mês civil (fecha e vence no último dia).
- **Transação:** `valor_centavos` é sempre positivo, e o sentido vai em `tipo`.
  - Saída com categoria de receita é inválida.
  - **Entrada com categoria de gasto é estorno:** abate o gasto da categoria, os orçamentos e as despesas, e não entra em receitas.
  - Categoria informada pelo usuário (na criação ou na edição) vira `categoria_definida_manualmente=True`, e as regras nunca sobrescrevem isso.
- **Divisão:** a original recebe `dividida=True` e sai das somas e da listagem padrão (`?incluir_divididas=true` mostra as originais). As partes são `Transacao` com `transacao_pai`, não mexem no saldo e só têm categoria, descrição e observação editáveis. A original fica com valor, conta, data, tipo e categoria travados até desfazer a divisão.
- **Regras:** comparam `descricao_original` e `descricao`, sem acentos e sem caixa (`services/texto.normalizar`). Vence a maior `prioridade`; no empate, a mais antiga. Ao corrigir a categoria, a resposta traz `sugestao_regra`, mas nada é criado.
- **Ocorrências:**
  - No banco o status é só `prevista` ou `paga`; "atrasada" é calculado na leitura.
  - **GET não escreve no banco.** O marcador `MesPreparado(usuario, mes_referencia)` diz que o mês já foi gerado e casado. Na leitura (`/ocorrencias/`, `/dashboard/resumo/`), `preparar_meses` faz um único SELECT nos marcadores e só gera, casa e marca os meses que faltam. Também geram: `sincronizar_recorrencia` (o mês atual **e todos os meses já marcados**) e a rotina diária do worker (`financas.tarefas.tarefa_preparo_diario`, 3h: o mês atual e os 3 seguintes, que são os da projeção; agendada pela migration `financas.0008`). `gerar_ocorrencias` continua idempotente. `casar_ocorrencias` roda ao criar ou editar transação, ao marcar ou desmarcar, e ao preparar um mês.
  - Criar uma recorrência gera o mês atual. Editar atualiza as previstas do mês atual em diante. Desativar apaga as previstas que ainda não venceram; definir `fim` apaga as previstas depois do fim. **Pagas nunca mudam.**
  - `Ocorrencia.transacao` é OneToOne: uma transação quita no máximo uma ocorrência. Desmarcar desliga `casamento_automatico`, para não vincular de novo sozinho.
- **Disponível ("quanto posso gastar de verdade", PR `feat/disponivel`, `Planejamento.posicao`, campo `posicao` no resumo e no fim-do-mes):**
  - **Saldo atual** = âncora + lançamentos realizados (`data <= hoje`, São Paulo) das contas ativas que não são cartão. A fatura só vira saída quando é paga.
  - **Comprometido** ("Já reservado") = o que já sei que vou pagar e ainda não paguei: (a) contas fixas do mês pendentes; (b) atrasadas de meses anteriores (só no mês atual, e só a partir do mês de cadastro da recorrência); (c) saídas agendadas (data futura) no mês; (d) faturas que vencem de hoje até o fim do mês, mais os pagamentos de fatura agendados.
  - **Disponível** = saldo atual − comprometido. Só existe no mês atual; é o número principal do Início.
  - **A receber** = receitas previstas pendentes (com as atrasadas, no mês atual) + entradas agendadas. **Não entra no disponível** (só conto com o que está na mão).
  - **Fim do mês projetado** = disponível + a receber + `outros` (transferências agendadas entre contas de caixa: 0 com as duas ativas; calculado como resíduo, para fechar sempre com `saldo_fim`).
  - **Mês futuro:** fim = início (fim projetado do anterior) − comprometido + a receber, sem disponível. **Mês passado:** só o realizado (comprometido e a receber zerados).
  - `inicio_estimado_ate`: o saldo do início do mês foi reconstruído para trás a partir de um ajuste posterior ao início; o app avisa no detalhamento que só está certo se tudo foi lançado.
  - Os itens do fim-do-mes trazem `grupo` (`contas_do_mes`, `atrasadas`, `gastos_futuros`, `faturas`, `a_receber`, `outros`). Sem query a mais: o resumo continua em ≤ 11.
  - **Invariantes (testes):** pagar uma conta pendente lançando o pagamento não muda o disponível (saldo e comprometido caem juntos); despesa avulsa realizada reduz saldo e disponível pelo mesmo valor; receita realizada aumenta os dois; receita planejada não mexe no disponível até entrar, e aí aumenta saldo e disponível; nada realizado conta de novo como previsto.
  - **Exceção documentada, "só marcar como paga":** marcar sem lançar o pagamento tira do comprometido sem mexer no saldo, então o disponível **sobe** (o dinheiro não saiu de nenhuma conta do app). O app avisa ("Marcar como paga sem lançar o pagamento não muda o seu saldo"), e no painel do Início marcar sempre lança. Conta paga no cartão só volta ao comprometido se a fatura vencer dentro do mês.
  - **Conta desativada:** fica fora do saldo e da projeção. Lançamento nos últimos 30 dias numa conta desativada gera o alerta `lancamento_em_conta_inativa` (com `conta`), e o Início oferece "Reativar". Nada some em silêncio. Lançamento sem conta não existe (`conta` é obrigatória; a API devolve 400).
- **Dashboard:**
  - As somas usam transações não ignoradas e não divididas.
  - `saldo_atual` é o saldo de hoje das contas ativas que não são cartão.
  - **Gasto realizado × previsto (PR `fix/gastos-previstos`, `MovimentoDoMes` em `dashboard/services.py`):**
    - Realizado: saídas do mês com `data <= hoje` − estornos, mais as contas fixas marcadas como pagas **sem** transação ("só marcar"), pelo valor da ocorrência.
    - Previsto: agendadas do mês (`data > hoje`) + ocorrências de conta não pagas do mês, pela categoria da recorrência. **Mês passado não tem previsto.** Ocorrência quitada por transação conta só pela transação (nada conta duas vezes).
    - `despesas_mes` é o realizado e `despesas_previstas` o previsto (a comparação com o mês anterior usa o realizado). `gastos_por_categoria` traz `realizado_centavos`, `previsto_centavos` e `total_centavos`; o percentual é sobre a soma dos totais.
    - Orçamentos: `gasto_centavos`/`percentual` são o realizado e definem a faixa (normal, **alerta a partir de 80%**, estourado a partir de 100%); `previsto_centavos`, `percentual_com_previsto` e `pode_estourar` (realizado + previsto > limite).
    - Uma query agrupada por categoria (mês e anterior) + uma das ocorrências pagas sem transação; as previstas vêm do `Planejamento`. O resumo continua em 11 queries.
    - No app: o previsto aparece na mesma cor, mais clara (`opacity` 0,4), na rosca e na barra do orçamento; o card de despesas mostra "gasto + R$ Y previsto" e o orçamento, "pode estourar". As **Análises** usam só o realizado.
  - `fatura_cartao` continua sendo a soma das saídas dos cartões no mês (o card de receitas e despesas). A fatura que sai da conta está em `fim_do_mes.faturas`.
  - **Planejamento** (`apps/dashboard/projecao.py`, classe `Planejamento`):
    - Carrega tudo em 3 queries: contas, a linha do tempo das transações agregada por dia e as ocorrências previstas. O resto é Python. O resumo fica em ≤ 11 queries mesmo com a projeção (há teste).
    - **Fim de um mês M atual ou futuro (projetado, acumula os meses do meio):** saldo de hoje + agendadas nas contas de caixa (T < data ≤ fim de M) + receitas previstas − contas previstas (ocorrências não pagas de M ou antes) − faturas que vencem de hoje até o fim de M.
    - **Mês passado:** o saldo real no último dia. `saldo_previsto_fim_mes` é igual a `fim_do_mes.saldo_fim` e nunca é nulo.
    - **Fatura que vence em V e fecha em C:** a dívida do cartão em C − as entradas no cartão entre C e V (pagamentos e estornos, reais ou agendados) − o que a projeção já deu como pago nas faturas anteriores. Nunca é negativa. Faturas vencidas antes de hoje contam como pagas.
    - **Atrasadas de meses anteriores** (ocorrências não pagas) entram na projeção e aparecem destacadas no mês atual, mas só a partir do mês em que a recorrência foi cadastrada (os meses antes disso são histórico).
    - **Detalhamento:** saldo no início + receitas − contas e gastos − faturas + atrasadas (receitas − contas) + outros = saldo no fim. "Outros" são as ignoradas e as transferências entre contas de caixa. Ele fecha sempre (há teste).
    - `a_pagar = 0` é o "Tudo pago": sem agendadas, contas ou faturas a pagar até o fim do mês.
    - `proximos_meses` traz a projeção do fim dos 3 meses seguintes. `GET /dashboard/fim-do-mes/?mes=` lista o que entrou no cálculo, e `GET /contas/{id}/fatura/` dá a próxima fatura do cartão (para o "Pagar fatura").
    - **Limitações conhecidas:**
      - pagamento de fatura lançado como saída comum, e não como transferência, conta duas vezes (o alerta `fatura_nao_ignorada` avisa);
      - não há juros nem rotativo;
      - parcelamento é lançado parcela a parcela;
      - uma conta fixa paga no cartão sai na data da ocorrência, não na fatura, até ser lançada;
      - agendada e ocorrência fora da tolerância do casamento (±10%, ±5 dias) contam duas vezes até o usuário vincular.
  - `proximas_contas` é relativo a hoje (7 dias).
  - `alertas` sinaliza um possível pagamento de fatura na corrente sem `ignorada` (com a Pluggy, isso vira exceção: a sincronização já ignora), conexões com problema ou consentimento vencendo e, só para superusuários, o `client_secret` da Pluggy vencendo ou vencido.
- **Transação do banco:** `status` é `postada` ou `pendente`. As pendentes entram nas somas, e o frontend mostra o selo. Editar `ignorada` pela API marca `ignorada_definida_manualmente`.

## Integração Pluggy (app `bancos`)

- **Trava `Usuario.pode_conectar_banco`** (padrão `False`; superusuários `True`). Ela é exigida em `connect-token/`, `POST conexoes/`, `vincular_item_pluggy`, na página de teste e no vínculo pelo webhook. **Motivo:** a doc da Pluggy descreve o Meu Pluggy como gratuito para ler os **próprios** dados. Liberar para outras pessoas depende de a Pluggy confirmar o uso por terceiros. Não libere para outros usuários sem essa confirmação.
- **Pluggy: o que a doc diz.**
  - Api key: 2 h, header `X-API-KEY`.
  - `client_secret`: vale **180 dias**. `PLUGGY_CLIENT_SECRET_CRIADO_EM` gera um alerta 15 dias antes; um 401 `CLIENT_SECRET_EXPIRED` não tem retry.
  - Connect token: 30 min, com as opções dentro de `options`.
  - Transações só pelo `GET /v2/transactions` (cursor `next`): o v1 sai do ar em 31/12/2026.
  - Item do Meu Pluggy é **proxy**: sem `PATCH` (não dá para forçar a atualização), com refresh a cada 24 h pelo Meu Pluggy.
  - É um item por banco.
  - A aplicação de desenvolvimento é limitada a 100 itens.
- **Cliente:** `apps/bancos/pluggy/cliente.py` (httpx).
  - A api key fica em cache **em memória** (não no banco).
  - Há retry em 429, 5xx e erros de rede.
  - O JSON é lido com `Decimal`.
  - Nunca logue credenciais, corpos de resposta, descrições ou valores.
  - Os testes nunca chamam a Pluggy: use respx ou o `FakeCliente` (`apps/bancos/tests/dados.py`), e as settings de teste usam credenciais fictícias.
- **Sinal do `amount`:**
  - Cartão: positivo é saída e negativo é entrada (pagamento ou estorno).
  - Corrente e poupança: o `type` decide (`DEBIT` é saída).
  - Saldo do cartão: `-balance` (limite usado).
- **Sincronização** (`services/sincronizar.py`):
  - **Janela:** 1ª vez da conta `PLUGGY_DIAS_PRIMEIRA_SYNC` (365); depois, a última completa − 7 dias. A janela só avança com sucesso total.
  - **Upsert e escritas:** o upsert é por `pluggy_transaction_id`. As escritas passam por `financas/services/transacoes.py` com `pelo_usuario=False, casar=False`; o casamento roda no fim, pelos meses afetados.
  - **O que a sincronização não toca:** categoria manual, `ignorada_definida_manualmente`, observação e descrição. Numa transação dividida, também valor, data e tipo.
  - **Categoria:** regras → `MapeamentoCategoriaPluggy` → nenhuma. Os mapeamentos padrão casam por palavra inteira do nome da categoria Pluggy (os ids não estão documentados). Com `category` nulo, tudo funciona.
  - **Ignoradas automáticas:** "Credit card payment", `PAGAMENTO_FATURA` e "Same person transfer".
  - **Transação que sumiu:**
    - Só o evento `transactions/deleted` apaga, e só sem intervenção do usuário (`Transacao.tem_intervencao_do_usuario`).
    - Sumir da janela apenas marca `removida_na_origem_em` (e `ignorada`, se não houver intervenção), e só com a conta lida inteira.
    - Se mais de 20% da janela sumir de uma vez, nada é marcado e o log fica `parcial`.
- **Webhook:** `POST /api/v1/bancos/webhook/<PLUGGY_WEBHOOK_SECRET>/`.
  - Segredo no path, porque o `webhookUrl` do connect token não manda headers customizados.
  - Com `PLUGGY_WEBHOOK_SIGNING_SECRET`, o HMAC `X-Pluggy-Signature` é obrigatório.
  - Idempotente por `eventId` (`EventoWebhook`).
  - Só enfileira e responde 200.
  - O item define o usuário; um `clientUserId` divergente é descartado.
  - O filtro `apps.core.logs.MascararSegredos` tira o segredo dos logs (gunicorn e django.request).
- **Dashboard:** expõe `ultima_sincronizacao` (a mais antiga entre as conexões ativas) e `conexoes_bancarias`. Não sincronize no request.
- **`fatura_cartao`:** continua sendo a soma das saídas do cartão no mês. O `GET /bills` da Pluggy parece trazer só faturas fechadas, então fica para depois.
- **Página de teste:** `/bancos/conectar/` (sessão do admin, só `DEBUG` ou superusuário). Widget fixado em `cdn.pluggy.ai/pluggy-connect/v2.11.0`.

## Frontend (`frontend/`)

PWA em React instalado na tela de início do iPhone. Mesmo repositório, mas com **imagem Docker própria** (`frontend/Dockerfile`; o `.dockerignore` da raiz exclui `frontend/` e `docs/`, e o build do backend não muda).

- **Stack:** Node 22 LTS (`.nvmrc`), pnpm (versão no `packageManager`), Vite, React, **TypeScript estrito** (`strict`, `noUncheckedIndexedAccess`). TypeScript fica na 5.x enquanto o typescript-eslint e o openapi-typescript não suportarem a 7. Rotas com React Router (`createBrowserRouter` em `src/App.tsx`), dados com **TanStack Query** (refetch ao voltar para o app e ao reconectar; sem retry em 4xx), formulários com **react-hook-form + zod** (use `zod/mini`, que pesa bem menos no bundle), ícones `lucide-react`.
- **Tipos da API:** gerados do OpenAPI (drf-spectacular) com `openapi-typescript`, por `pnpm gen:api` (`make front-gen-api`). O comando roda `manage.py spectacular --settings=config.settings.test`, sem banco. `src/api/schema.yaml` e `src/api/schema.d.ts` são versionados, e o job `api-schema` do CI falha se estiverem desatualizados. **Mudou serializer ou view? Rode `make front-gen-api` e commite.** O cliente é `openapi-fetch` (`src/api/cliente.ts`). Use `exigir()` (`src/api/erros.ts`) para transformar erro em `ErroApi` e centralize as consultas em `src/api/consultas.ts`.
- **Dinheiro:** sempre centavos inteiros, como na API. Formate com `formatarCentavos` e leia o que o usuário digita com `lerValor`/`mascararValor` (`src/lib/dinheiro.ts`). **Nunca use `parseFloat` nem divisão para somar** (`somarCentavos`). O formato é pt-BR com espaço não separável: `R$ 1.234,56`, e `−` tipográfico nos negativos.
- **Datas e mês:** o mês de referência é `"AAAA-MM"` (`src/lib/mes.ts`, aritmética inteira). Datas `"AAAA-MM-DD"` são lidas com `lerData` (meia-noite local). **Nunca use `new Date("AAAA-MM-DD")`**, que é UTC e no Brasil vira o dia anterior. O mês selecionado é global (`useMes`, guardado no `sessionStorage`).
- **Dados e cache (decisões do PR `fix/desempenho`):**
  - `staleTime` padrão de 60 s. Consultas por mês (resumo, evolução, ocorrências, transações, sem categoria) usam `placeholderData: keepPreviousData`, e a tela mostra os dados anteriores esmaecidos (`Esmaecido`, com `aria-busy`) até os novos chegarem.
  - **Prefetch das abas** (`api/prefetch.ts`, `layout/usePrefetchAbas.ts`): ao entrar no `LayoutApp`, ao trocar de mês e ao voltar para o app. Usa `queryClient.query(...).catch(noop)` (o `prefetchQuery` está depreciado), sem `placeholderData`. A chave de Transações sem filtro vem de `filtrosPadrao(mes)`.
  - **Abertura:** com um refresh salvo, `RotaProtegida` já renderiza as telas durante `verificando`. As consultas esperam a renovação única de `sessao.ts` e saem juntas quando ela volta.
  - **Cache persistido** (`lib/cachePersistido.ts`): uma cópia dos grupos de leitura do TanStack Query no `localStorage` (24 h, com versão do formato), restaurada na abertura para mostrar dados na hora.
    - Os dados restaurados entram **sempre** marcados como velhos (stale-while-revalidate): a tela mostra e busca de novo.
    - A cópia guarda o id do usuário (`/me/`). Sem ele, nada é gravado nem restaurado; se o `/me/` da sessão vier diferente, a cópia é apagada e as consultas recomeçam.
    - É apagada no login, no registro e no logout, e só é gravada com sessão.
    - O risco é o mesmo, já aceito, do refresh no `localStorage`. Mudou o formato de uma resposta de um jeito incompatível? Aumente `VERSAO`.
  - **Toda escrita invalida e refaz (PR `fix/dados-sempre-atualizados`).** O ponto central é o `MutationCache` de `lib/queryClient.ts`, com a lógica em `api/sincronizacao.ts`. Depois de qualquer mutação bem-sucedida, ele faz três coisas, nesta ordem:
    1. Cancela, com `cancelQueries(..., { revert: false })`, só as buscas **fora da tela** em andamento. Uma busca dessas foi lida antes da gravação e, ao chegar, apagaria a invalidação (a causa do bug: o prefetch do resumo deixava o Início com o saldo antigo por 60 s). As canceladas que tinham dados voltam a `success`, marcadas como velhas, e são refeitas.
    2. Roda `invalidateQueries()` em tudo, o que refaz o que está na tela.
    3. Refaz as consultas do mês aberto (`prefetchAbas`), registradas pelo componente `layout/Sincronizacao`.
  - **A mutação espera os dados novos**, então o formulário fecha com a tela já atualizada e o "Salvar" fica em carregamento (`isPending`). A espera vai até `LIMITE_ESPERA_MS` (4 s); passou disso, a mutação termina e o refetch continua em segundo plano, com o indicador visível.
  - Os hooks de `api/mutacoes.ts` não têm `onSuccess` de invalidação. Recebem `meta` opcional (`MetaMutacao`):
    - `erroTratado` (`ERRO_NO_FORMULARIO`): o formulário mostra o erro, então não há aviso global, a não ser sem conexão;
    - `esperar: false`: um passo intermediário (o lançamento antes de marcar a conta como paga);
    - `invalidar: false`: para não invalidar nada.
  - **Sem atualização otimista**, porque projeção, fim do mês e casamento são do backend. A exceção é a reordenação das regras, que é otimista com rollback.
  - **Falha ao gravar:** o `onError` global mostra um aviso vermelho ("Não foi salvo. ..."), a não ser com `erroTratado`. Sem conexão, o aviso sempre aparece. As mutações usam `networkMode: 'always'`: offline, falham na hora em vez de ficarem pausadas com o "Salvar" girando.
  - **Volta do segundo plano:** `refetchOnWindowFocus: 'always'` e `refetchOnReconnect: 'always'`, mesmo com dados dentro do `staleTime`. O `acompanharVoltaDoSegundoPlano` escuta `visibilitychange` e o `pageshow` do bfcache. O `staleTime` de 60 s é só para a troca de abas.
  - **Indicador de sincronização** (`layout/IndicadorSincronizacao`): três pontos discretos no topo (`progressbar` "Sincronizando") quando uma busca ou gravação passa de 300 ms.
  - **Puxar para atualizar** (`layout/puxarParaAtualizar.ts`, ligado pelo `TelaRolavel` com `aoPuxar` no `LayoutApp`): eventos de toque próprios no `main[data-rolagem]`, porque o documento não rola e não há o gesto nativo.
    - Só começa com a rolagem no topo, um dedo, sem painel aberto, e com o movimento para baixo e mais vertical que horizontal.
    - O `preventDefault` só acontece no puxão confirmado.
    - Soltando além de 64 px, chama `atualizarTudo`, com um indicador próprio por até 4 s.
- **Sessão (`src/auth/sessao.ts`):** o access fica em memória e o refresh no `localStorage` (risco aceito nesta fase). No 401, o app renova e repete a requisição. A renovação é **única** (promessa compartilhada + `navigator.locks` entre abas), porque o backend rotaciona o refresh e põe o antigo na blacklist; dentro da trava, o refresh é relido do storage. Refresh recusado (400/401) faz logout; erro de rede ou 5xx não faz (offline). *Melhoria futura:* refresh em cookie `HttpOnly; Secure; SameSite=Strict` em `/api/v1/auth/`, viável pela mesma origem.
- **Design system (`src/ui/`):** tokens no `@theme` de `src/index.css` (Tailwind v4), seguindo `docs/design/telas/`:
  - Cores: `fundo` #0E1113, `cartao` #171B1F, `divisoria` #242A30, `texto` #F2F4F3, `secundario` #9AA3AB, `destaque` #C6F36B (receitas e ações principais), `despesa` #FF8A6B, `alerta` #F3C96B, e as `cat-*` das categorias.
  - Fontes: Space Grotesk (`font-num`/`.num` para números e títulos) e Inter, self-hosted via `@fontsource-variable`.
  - Componentes: `Botao`, `Cartao`, `Campo`, `CampoValor`, `Lista`/`ItemLista`, `Segmentado`, `Chip`, `Sheet` (dialog nativo), `MesSeletor`, `Cabecalho`, `Avatar` e os estados `Carregando`/`Vazio`/`Erro`/`TelaOffline`/`EstadoConsulta`.
  - Use os componentes e os tokens; não use cores soltas.
- **iPhone:**
  - Alvos de toque ≥ 44 px (`min-h-11`/`size-11`).
  - Safe areas com `pt-safe`/`pb-safe`/`px-safe`, e `100dvh` (`min-h-dvh`).
  - Inputs com fonte ≥ 16 px (senão o Safari dá zoom).
  - `inputmode="decimal"` no valor.
  - Não desenhe barra de status falsa.
  - **Layout travado (PR `fix/layout-travado`):**
    - `html`/`body` não rolam (`overflow: hidden`, `overscroll-behavior: none`). O `#root` é `fixed` e ocupa a área visível (`--altura-visivel`/`--topo-visivel`).
    - Cada tela tem **um único** container de rolagem, `main[data-rolagem]` (CSS em `index.css`; `overflow-x: hidden` só como proteção). Use `layout/TelaRolavel` (props `topo` e `rodape` ficam fora da rolagem). O `Cabecalho` (e o topo do Início) é `sticky` com `classesCabecalhoFixo`, e a barra inferior fica no fluxo, fora da rolagem (não é mais `fixed`).
    - **Teclado:** `layout/viewport.ts` acompanha o `visualViewport`: encolhe o app para a área visível, põe `data-teclado` no `<html>` (variante Tailwind `teclado:`; a barra inferior some) e expõe `--fundo-visivel` (altura do teclado), usado pelo `Sheet` e pelos avisos. O "Salvar" do lançamento fica fora da rolagem, logo acima do teclado.
    - **Painel aberto:** `html:has(dialog[open])` trava a rolagem do `main`, e o `Sheet` (`data-rolagem`, `overscroll-behavior: contain`) é o único que rola.
    - **Zoom desligado:** `maximum-scale=1, user-scalable=no` no viewport, `touch-action: manipulation` e `travarZoom()` (cancela `gesturestart`/`gesturechange`). As fontes são em px; o Dynamic Type do iOS não se aplica.
    - **Nada mais largo que a tela:** em linha com texto e valor, o texto tem `min-w-0` + `truncate` e o valor `shrink-0`. Valor em fonte grande usa `lib/tamanhoTexto.tamanhoPorComprimento` (o card do fim do mês e o `CampoValor`).
- **CSP:** sem `unsafe-inline`. Estilo dinâmico só pela prop `style` do React (CSSOM, permitido); nunca `<style>` inline nem atributo `style` em HTML estático. Nada de CDN: tudo é servido pela própria origem.
- **PWA:**
  - `vite-plugin-pwa` (generateSW) com `registerType: 'prompt'`: o aviso "Nova versão disponível" fica em `src/pwa/AvisoAtualizacao.tsx`, e o app procura atualização ao voltar para o primeiro plano.
  - O precache é **só do shell**. Respostas da API nunca passam pelo cache do service worker: `runtimeCaching: []`, e o `navigateFallback` ignora `/api`, `/admin`, `/static` e `/versao.json`. A config fica em `src/pwa/configWorkbox.ts`, com teste; o `e2e/sw.spec.ts` confere o `dist/sw.js` gerado.
  - Os ícones são gerados de `public/icone.svg` com `pnpm gen:icones` e versionados.
- **Testes:** Vitest + Testing Library (`src/**/*.test.ts(x)`). Utilitário novo vem com teste; tela nova vem com teste de comportamento.
  - **`<dialog>` no jsdom:** o jsdom não tem `showModal()`/`close()`. Em teste que depende do evento `close` (assíncrono, como nos navegadores), use `simularDialogoNativo()` de `src/test/dialogo.ts`.
  - **Ponta a ponta (Playwright, `frontend/e2e/`):** WebKit emulando o iPhone 15, contra o build de produção (`vite preview`) e uma **API falsa com estado** (`e2e/apiFalsa.ts`, via `page.route`; rota não prevista faz o teste falhar). Não precisa de backend. Cobre receita fixa com categoria, conta fixa, lançamento rápido e pagar fatura. O `e2e/atualizacao.spec.ts` confere que, depois de criar, editar ou apagar um gasto e de criar e pagar uma conta fixa, o Início (saldo e "Para onde foi o dinheiro"), a lista e o saldo da conta mudam **sem recarregar**. Também cobre a corrida com o prefetch atrasado (`api.atrasar(rota, ms)`) e o puxar para atualizar. A API falsa calcula o saldo das contas e o resumo pelo estado (fora do modo `longos`). Localmente: `make front-e2e`, que roda na imagem oficial do Playwright (o WebKit precisa de bibliotecas do sistema); a versão da imagem vem do `@playwright/test` instalado. No CI: job `front-e2e`, só com mudança no frontend, **dentro da imagem oficial do Playwright** (`container:`; a versão vem do `pnpm-lock.yaml`, lida no job `mudancas`), e o `deploy-frontend` depende dele. Fluxo crítico novo ganha um teste aqui.
    - `e2e/layout.spec.ts`: em cada tela principal (normal e com textos/valores longos: `instalarApiFalsa(page, { longos: true })`), nada passa da largura (documento, containers de rolagem e elementos fora da tela), o documento não rola e a barra inferior (ou o "Salvar" do lançamento) não sai do lugar ao rolar até o fim; também os painéis e o zoom. O WebKit móvel do Playwright não simula arrasto nem roda do mouse: role com `scrollTop`.
  - **Helpers:** `src/test/utils.tsx` tem `renderizarRotas`, com router em memória, QueryClient, auth falsa, mês e avisos.
  - **API falsa:** `src/test/apiFalsa.ts` troca o `fetch` por rotas do tipo `'PATCH /api/v1/transacoes/:id/'`, registra as chamadas e usa `RespostaFalsa` para os erros. As fixtures ficam em `src/test/fixtures.ts`.
  - **"Hoje" é fixo** em 27/11/2026 às 10h (`vi.useFakeTimers({ toFake: ['Date'] })` no `setup.ts`).
  - **Dinheiro formatado tem espaço não separável:** nas asserções, use regex com `\s` (ex.: `/R\$\s32,50/`) e nunca um `\u00a0` literal. Lint com ESLint (typescript-eslint strict type-checked, `--max-warnings 0`) + Prettier (100 colunas).
- **Organização:** `src/api`, `src/auth`, `src/estado`, `src/lib`, `src/ui`, `src/layout`, `src/pwa`, `src/telas`. Nomes em português sem acentos. Arquivos de componente exportam só componentes (regra do react-refresh): contextos e funções ficam em `.ts` separado.
- **Navegação:** a barra inferior tem 5 abas: Início (`/`), Transações (`/transacoes`), "+" (`/lancamento`), Contas do mês (`/contas`) e Análises (`/analises`). As contas manuais (corrente, poupança, cartão, carteira) ficam em Ajustes → Minhas contas (`/ajustes/contas`), no lugar da tela "Contas conectadas" do design.
- **Telas e decisões (PR B):**
  - **Primeiro acesso:** sem nenhuma conta, `ExigeContas` leva a `/boas-vindas` (contas manuais com saldo inicial) e depois a `/boas-vindas/fixas` (salário e contas fixas, que dá para pular).
  - **Cartão manual:** o usuário informa a **fatura em aberto** (positiva), e o app grava `saldo_centavos` **negativo**, porque cada gasto no cartão é uma saída que diminui o saldo. Exibição: fatura = `-saldo`, disponível = `limite + saldo` (`lib/contas.ts`).
  - **Lançamento rápido** (`/lancamento`, tela cheia sem a barra):
    - Depois do valor são 2 toques: categoria e "Salvar".
    - A data padrão é hoje. A conta padrão é a última usada (`localStorage`); sem ela, a primeira ativa que não é cartão.
    - Sem descrição, usa o nome da categoria.
    - O aviso de sucesso tem "Desfazer".
    - `LayoutApp` pré-carrega contas e categorias, para o formulário abrir pronto e o foco no valor abrir o teclado no mesmo toque.
  - **Transações:** os filtros ficam na URL (`?categoria=`, `?conta=`, `?sem_categoria=1`, `?busca=`, `?editar=<id>`); o dashboard e os alertas usam esses links. A edição manda no PATCH **só os campos alterados**, para não marcar categoria manual à toa. Depois de trocar a categoria, a `sugestao_regra` vira um aviso com "Criar regra" (`POST /regras/`).
  - **Contas do mês:**
    - **Marcar como paga, por padrão, lança o pagamento** (cria a transação na conta padrão da recorrência ou na última usada) e chama `marcar-paga` com o `transacao` criado. Desligando "Lançar o pagamento", só marca.
    - **Desmarcar** oferece apagar o lançamento vinculado: primeiro `desmarcar` (desliga o casamento automático), depois apaga.
    - Receita atrasada mostra só "previsto dd/mm", sem destaque de urgência.
    - O cadastro de recorrências fica no "+" do topo; a lista completa fica em `/contas/fixas`.
  - **Dashboard:**
    - Os alertas da Pluggy (`conexao_com_problema`, `consentimento_vencendo`, `pluggy_segredo_*`) e a última sincronização não aparecem.
    - **Card principal (PR `feat/disponivel`, `telas/inicio/FimDoMes.tsx`, `lib/posicao.ts`):** no mês atual, "Disponível" em destaque, a linha "Na conta hoje · Já reservado" e, embaixo, "A receber" e "Fim de <mês> projetado". Disponível negativo: o card fica `bg-despesa` com "Faltam R$ X para cobrir o que você já vai pagar". No mês futuro, "Fim de <mês> projetado" (início, a receber, já reservado); no mês passado, "Quanto sobrou no fim de <mês>" com o detalhamento real. O selo é "R$ X a pagar", "Tudo pago" ou "Saldo real". Sem conta de caixa ativa, o card pede para cadastrar a conta e informar o saldo.
    - Um toque no card abre "O que entrou no cálculo": na conta hoje (cada conta com "Ajustar"), já reservado por grupo (contas do mês e atrasadas com "Marcar como paga", que sempre lança o pagamento; gastos agendados; faturas com "Pagar"), a receber e o resultado. O botão "Ajustar saldo" do card abre direto o ajuste quando há uma conta de caixa só. Abaixo do card, a faixa com o fim dos próximos 3 meses leva ao mês tocado.
    - **Ajustar saldo** (`telas/contas/AjustarSaldo.tsx`): também em Minhas contas (Editar → "Ajustar saldo", ou `/ajustes/contas?ajustar=<id>`). Mostra o antes e o depois da conta, do saldo atual e do disponível (o disponível muda pela mesma diferença do saldo) e só grava no "Confirmar ajuste". O lançamento e a edição de transação avisam quando a data é anterior ao `data_ancora` da conta ("não altera o saldo atual") e salvam normalmente.
    - O Início não busca mais `/ocorrencias/`: o selo vem do resumo.
    - A rosca agrupa a partir da 6ª categoria em "Outros".
  - **Cores das categorias (PR C1):** o app usa a `cor` salva da **categoria raiz** (a subcategoria herda a da pai). A paleta do design pelo nome (`lib/categorias.ts`) é a alternativa quando a cor é a genérica do backend (`#9E9E9E`) ou não tem contraste ≥ 3:1 no `cartao`. A tela de categorias oferece `PALETA_CATEGORIAS` (12 cores do design, todas com contraste conferido em teste). A migration `financas.0011` levou as cores (e os ícones de Lazer, Assinaturas e Outras receitas) das categorias padrão para o design, só onde ainda estavam como o original.
  - **Ícones das categorias:** o SF Symbol salvo em `icone`, se estiver na grade (`ui/iconesCategoria.ts`, `ICONES_CATEGORIA`); senão, por nome, como no design.
  - **`Sheet`:** o evento `close` do `<dialog>` chega assíncrono. Os fechamentos programáticos são contados para não fecharem um painel reaberto logo em seguida (há teste).
    - **Painel dentro de painel** (ex.: o seletor de categoria no formulário de conta fixa ou na edição de transação): `close` e `cancel` não borbulham no DOM, mas o React os propaga pela árvore de componentes. Por isso o `Sheet` só reage ao evento do próprio `<dialog>` (`target === currentTarget`); sem isso, escolher a categoria fechava também o formulário (bug do PR `fix/form-recorrencia-categoria`, há teste).
    - **Todo `<button>` declara `type`** (`type="button"` se não envia o formulário). O ESLint falha sem ele (`no-restricted-syntax`). `Botao` e `BotaoIcone` já usam `button` por padrão.
- **Ajustes (PR C1):** a engrenagem do Início abre `/ajustes`: Minhas contas, Categorias (`/ajustes/categorias`), Regras (`/ajustes/regras`), Orçamentos (`/ajustes/orcamentos`), Exportar CSV (painel) e Sair. Nada da Pluggy aparece.
  - **Categorias:** por tipo (Gastos/Receitas), subcategorias embaixo da pai e as desativadas no fim. Nome, "Dentro de" (sem 3º nível), grade de ícones e paleta (só na raiz). Apagar categoria em uso dá 409 (`services/categorias.mensagem_categoria_em_uso`, "Esta categoria tem N transações..."), e o painel oferece desativar. Desativar a pai desativa as subcategorias; subcategoria não reativa com a pai desativada. Apagar leva as regras e os orçamentos dela (CASCADE), e o painel avisa.
  - **Regras:** na ordem em que valem; ↑/↓ chamam `POST /regras/reordenar/` (todas as regras, sem repetir; otimista no cache). Regra nova entra acima de todas. O formulário mostra a prévia (`POST /regras/previa/`, com debounce): total, quantas mudariam e até 5 exemplos, sem considerar a prioridade das outras. "Aplicar às transações existentes" usa `aplicar/` (agora num `bulk_update`, nunca nas de categoria manual).
  - **Orçamentos:** no mês global (`MesSeletor`), `GET /dashboard/orcamentos/?mes=` (`financas/services/orcamentos.progresso_do_mes`, 5 queries; o mesmo `progresso` do resumo). A linha (`ui/LinhaOrcamento`, também no card do Início, que mostra os 4 mais perto do limite e "Ver todos") tem o realizado cheio, o previsto claro, "pode estourar" e "estourou". `repetir` (padrão ligado no novo) copia para os 11 meses seguintes sem orçamento, sem sobrescrever.
  - **Aviso no lançamento:** `alerta_orcamento` no POST de transação (só saída realizada, quando a faixa muda para alerta ou estourado; orçamento da categoria ou da pai) vira a segunda linha discreta do aviso (`Aviso.detalhe`), com o "Desfazer".
  - **CSV:** gerado no backend (`services/exportacao.py`: `;`, UTF-8 com BOM, `dd/mm/aaaa`, "Pai > Sub", valor negativo nas saídas, prefixo `'` contra injeção de fórmula; nome `transacoes_AAAA-MM.csv` ou `transacoes_<inicio>_a_<fim>.csv`). No app, em dois toques: "Gerar arquivo" busca e "Compartilhar arquivo" abre a folha do iPhone (Web Share API; o Safari só abre direto no toque, não depois da rede). Sem Web Share, baixa.
  - **Pluggy:** a rotina diária só avisa do `client_secret` quando há conexão ativa (há teste de que conexões inativas não entram nem geram aviso).
- **Análises (PR C2, `docs/design/telas/Analises.dc.html`):** `GET /dashboard/analises/?periodo=mes|6meses|ano&ate=AAAA-MM` (`apps/dashboard/analises.py`, **5 queries**, teto 6 no `test_desempenho`).
  - **Períodos:** mês × mês anterior; 6 meses × os 6 anteriores; **ano = janeiro até `ate` × o mesmo intervalo do ano anterior**. O `ate` é o mês global; o período fica no estado da tela (padrão "Mês").
  - **Só o realizado:** agendadas (data > hoje) ficam de fora; ignoradas e divididas como no dashboard; estornos abatem; "só marcar" conta pelo valor da ocorrência. Os gastos por categoria são pela raiz.
  - **Frase de resumo** (`frase_de_resumo`, sem IA): "Você gastou R$ 535 a menos que em outubro, principalmente em Alimentação." (a categoria com a maior variação na mesma direção). Variantes: a mais, o mesmo (diferença < R$ 1), sem período anterior e sem gastos. Valores arredondados para reais. `destaque` é o trecho que a tela realça (verde para menos, coral para mais). Rótulos (`Novembro × outubro`, `jun–nov`, `2026 × 2025 (jan–nov)`) vêm do backend.
  - **Evolução:** cada categoria traz os 12 meses até o fim do período; o toque abre o painel com barras (`ui/Graficos.BarrasCategoria`, SVG próprio; os meses do período em cor cheia).
  - **Onde mais gasto:** saídas agrupadas por `services/texto.chave_da_descricao` (a normalização das regras sem números e símbolos, a mesma da `sugestao_regra`), com total e vezes; **maiores gastos:** as 5 maiores saídas.
  - **Assinaturas:** mesma chave com o total do mês dentro de ±10% da mediana em ≥ 3 dos 4 meses até `ate`. Fica de fora o que já é conta fixa (pagamento vinculado a ocorrência ou chave igual ao nome de uma recorrência ativa). "Transformar em conta fixa" abre o `FormRecorrencia` com nome, valor (mediana), dia, categoria e conta mais comuns (`PredefinicaoRecorrencia` ganhou `valor`, `dia`, `categoriaId` e `contaPadrao`).
  - O cache fica sob `['dashboard', 'analises', periodo, ate]`: invalida com qualquer escrita, como todo o cache; o prefetch das abas carrega o "Mês".
- **Roadmap:**
  - PR A (feito): fundação.
  - PR B (feito): telas diárias, com gráficos em **SVG próprio** (sem Recharts).
  - PR `feat/planejamento-mensal` (feito): saldo por âncora, agendadas, projeção do fim do mês e "Pagar fatura". O "Pagar fatura" fica em Minhas contas (cartão → Editar → "Pagar fatura") e no detalhamento do fim do mês. O usuário escolhe a origem, o valor (padrão: a próxima fatura) e a data (futura vira agendada).
  - PR `fix/gastos-previstos` (feito): realizado × previsto no resumo, na rosca e nos orçamentos.
  - PR C1 `feat/ajustes-categorias-orcamentos` (feito): tela de Ajustes (veja acima).
  - PR C2 `feat/analises` (feito): aba Análises (veja acima).
  - PR `feat/disponivel` (feito): âncora com data, "Ajustar saldo" com histórico e o card "Disponível".
  - PR C3 `feat/backup-diario`: backup diário criptografado com **age por par de chaves** (`BACKUP_CHAVE_CRIPTOGRAFIA` guarda só a chave pública; a privada fica com o dono) num S3 compatível (R2).
- **Dev local:** `make front-dev` (Vite em :5173, com proxy de `/api`, `/admin` e `/static` para `localhost:8000`). `make up-api` sobe também o serviço `front` (imagem nginx de produção) em :8080.
- **Deploy:**
  - Serviço próprio no Easypanel (Build Path `/frontend`, Dockerfile, porta **8080**, `nginxinc/nginx-unprivileged`).
  - O nginx (`frontend/nginx/`):
    - serve o SPA (fallback para `index.html`; `/assets/*` com cache de 1 ano e `immutable`; `index.html`, `sw.js`, `manifest.webmanifest` e `versao.json` sem cache);
    - aplica os cabeçalhos de segurança só nas rotas do app;
    - faz proxy de `/api/`, `/admin/` e `/static/` para `API_UPSTREAM` (`http://<projeto>_<serviço>:8000`, resolvido em runtime pelo `NGINX_RESOLVER` 127.0.0.11);
    - repassa `Host`, `X-Forwarded-For` (`$proxy_add_x_forwarded_for`) e `X-Forwarded-Proto` **vindo do Traefik** (não o `$scheme`, que é `http` e causaria loop de redirect).
  - `/versao.json` traz o `GIT_SHA` (build arg, declarado depois do build para não invalidar o cache).
  - CD: job `deploy-frontend` (push na `main` com mudança em `frontend/`, CI do frontend verde, incluindo o `front-e2e`, **depois do job `deploy` da API** quando o backend também mudou). Ele chama o segredo `EASYPANEL_FRONTEND_DEPLOY_WEBHOOK` (sem o segredo, pula com aviso) e espera `${vars.FRONTEND_URL}/versao.json` responder o SHA, por até 10 min.

## Convenções de código

- **Apps** ficam em `apps/<nome>/` com `name = "apps.<nome>"`. Cada app tem `models.py`, `serializers.py`, `views.py`, `urls.py`, `admin.py`, `services.py` (regras de negócio fora das views) e `tests/` (com `factories.py`).
- **Apps de domínio:** `financas` (todo o domínio: categorias, contas, transações, regras, recorrências, ocorrências e orçamentos), `dashboard` (leitura agregada, sem models) e `bancos` (integração Pluggy: `ConexaoPluggy`, `SincronizacaoLog`, `MapeamentoCategoriaPluggy`, `EventoWebhook`; regras em `apps/bancos/services/`). `ContaFinanceira.conexao_pluggy` é FK (`SET_NULL`) para `bancos.ConexaoPluggy`. `EventoWebhook` é infraestrutura (sem `usuario`). As regras de negócio do `financas` ficam em `apps/financas/services/` (um módulo por assunto) em vez de um `services.py` único.
- **Views de domínio:** herde de `apps.core.api.DoUsuarioViewSet` (ou `DoUsuarioSomenteLeituraViewSet`) e defina `model`. A base filtra por `usuario=self.request.user`, grava `usuario` no `perform_create`, devolve 409 em `ProtectedError`/`RestrictedError` e trata o `swagger_fake_view`. Nunca use `Model.objects.all()` numa view.
- **Serializers:** liste os `fields` explicitamente (nada de `__all__`) e deixe `usuario` fora ou como `read_only`. Toda FK recebida no body usa `apps.core.api.CampoDoUsuario(Model)`, que só aceita objetos do usuário autenticado (id de outro usuário → 400). Unicidades que envolvem `usuario` são validadas no `validate()` do serializer, porque `usuario` não vem no body.
- **Escritas com efeito colateral passam pelos serviços:** transações por `services/transacoes.py`, que cuida do saldo, das regras e do casamento; recorrências por `sincronizar_recorrencia`. O admin também chama esses serviços.
- **Models de domínio:** herdam de `ModeloBase`, têm `usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name=...)` e um índice que começa por `usuario`.
- **Dinheiro:** campos `valor_centavos` / `*_centavos` (`BigIntegerField`). Conversão para reais só na apresentação (frontend).
- **Testes:** pytest + pytest-django + factory_boy. As fixtures `api_client`, `usuario`, `outro_usuario` e `cliente_autenticado` estão no `conftest.py` da raiz. Testes rodam contra Postgres de verdade (`make up`).
- **Lint:** ruff (`make lint` / `make format`), com linha de até 100 caracteres. O pre-commit roda ruff e checks básicos.
- **Migrations:** sempre commitadas junto com o model. O CI falha se faltar migration (`makemigrations --check`).
- **RLS (Supabase):** toda tabela do schema `public` tem `ENABLE ROW LEVEL SECURITY` sem policies, para bloquear a Data API (PostgREST/`anon`). Isso é aplicado pelo sinal `post_migrate` em `apps/core/rls.py` a cada `migrate` e cobre tabelas novas sozinho. **Defesa extra:** no banco de produção, `anon` e `authenticated` não têm nenhuma permissão nas tabelas, sequences e funções do `public`, e os default privileges do `postgres` no `public` não concedem mais nada a eles (feito por `scripts/migrar_banco.sh`). Não conceda permissões a esses papéis. **Não crie migration para isso, não crie policies e nunca use `FORCE ROW LEVEL SECURITY`**: o Django conecta como dono das tabelas, e o RLS sem FORCE não se aplica ao dono. O teste `apps/core/tests/test_rls.py` falha se alguma tabela ficar sem RLS. Em produção, confira com `manage.py verificar_rls`. A Data API deve ficar desligada no painel do Supabase.
- **Fluxo:** branch `feat/...` ou `fix/...` a partir da `main`, commits pequenos, PR com descrição e `make lint` + `make test` verdes (e `make front-lint` + `make front-test` + `make front-e2e` quando mexer no frontend).

## Comandos (Makefile)

| Comando | O que faz |
|---|---|
| `make setup` | `uv sync`, cria o `.env`, instala o pre-commit, sobe o Postgres, roda `migrate` e `createcachetable` |
| `make up` / `make down` | Sobe e para o Postgres local (docker-compose) |
| `make up-api` | Postgres + API com a imagem de produção em `:8000` |
| `make run` | `runserver 0.0.0.0:8000` |
| `make test` | pytest |
| `make lint` / `make format` | ruff check/format |
| `make migrate` / `make makemigrations` | migrations |
| `make superuser` | `createsuperuser` |
| `make convite ARGS="--email x@y.com --dias 7"` | `criar_convite` |
| `make shell` | shell do Django |
| `manage.py criar_categorias_padrao <email>` | Categorias padrão para um usuário existente (idempotente) |
| `manage.py gerar_ocorrencias --mes AAAA-MM [--email]` | Gera as ocorrências do mês (idempotente) |
| `manage.py verificar_rls` | Lista dono e RLS das tabelas do `public`; falha se houver problema |
| `manage.py diagnosticar_latencia` | Latência até o banco, reuso de conexão e custo dos endpoints (sem dados) |
| `make worker` | Worker da fila (`qcluster`) |
| `manage.py vincular_item_pluggy <email> <item_id>` | Vincula um item da Pluggy a um usuário (exige `pode_conectar_banco`) |
| `manage.py sincronizar_pluggy [--email] [--item]` | Sincroniza agora, sem a fila |
| `manage.py agendar_sincronizacao` | Recria os agendamentos diários: Pluggy (4h) e preparo dos meses (3h). Idempotente |
| `make front-install` | Dependências do frontend (`pnpm install --frozen-lockfile`) |
| `make front-dev` | Frontend em :5173, com proxy para a API local |
| `make front-test` / `make front-lint` | Vitest / ESLint + Prettier + `tsc` |
| `make front-e2e [ARGS=...]` | Playwright no WebKit (iPhone), via Docker, com API falsa |
| `make front-build` | Build de produção (`frontend/dist`) |
| `make front-gen-api` | Regenera `frontend/src/api/schema.{yaml,d.ts}` a partir do backend |
