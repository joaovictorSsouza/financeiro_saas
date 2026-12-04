# financeiro_saas: app de controle financeiro pessoal

[![CI](https://github.com/joaovictorSsouza/financeiro_saas/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/joaovictorSsouza/financeiro_saas/actions/workflows/ci.yml)

App de finanças pessoais em monorepo: a **API** em Django + Django REST Framework fica na raiz, e o **frontend** (PWA em React para instalar na tela de início do iPhone) fica em [`frontend/`](#frontend-pwa). Cada usuário vê **somente os próprios dados**, e o cadastro é **apenas por convite**.

- **API:** Python 3.12, Django 5.2 LTS, DRF, JWT (simplejwt), PostgreSQL 17, uv, pytest, ruff.
- **Frontend:** Node 22, pnpm, Vite, React, TypeScript estrito, Tailwind CSS, TanStack Query, PWA (Workbox).
- **Produção:** Easypanel, com dois serviços (API e frontend com nginx) na **mesma origem**, e o Postgres do Supabase (Session pooler).

---

## Rodando no WSL do zero

Pré-requisitos: Windows com WSL2 (Ubuntu) e Docker Desktop com a integração WSL ligada.

> Trabalhe sempre dentro do filesystem do Linux (`~/projetos/...`), nunca em `/mnt/c/...`. Em `/mnt/c` tudo fica muito mais lento e os file watchers não funcionam.

```bash
# 1. Ferramentas básicas
sudo apt update && sudo apt install -y git make curl

# 2. uv (gerenciador de Python e de dependências)
curl -LsSf https://astral.sh/uv/install.sh | sh
source ~/.bashrc   # ou abra um terminal novo

# 3. Código
mkdir -p ~/projetos && cd ~/projetos
git clone https://github.com/joaovictorSsouza/financeiro_saas.git
cd financeiro_saas

# 4. Tudo de uma vez: instala dependências (e o Python 3.12, via uv), cria o .env,
#    instala o pre-commit, sobe o Postgres, aplica migrations e cria a tabela de cache
make setup

# 5. Edite o .env e troque DJANGO_SECRET_KEY por uma chave aleatória:
uv run python -c "import secrets; print(secrets.token_urlsafe(50))"

# 6. Crie seu usuário admin e rode a API
make superuser
make run          # http://localhost:8000
```

Endereços úteis em desenvolvimento:

| URL | O que é |
|---|---|
| http://localhost:8000/api/health/ | Health check (testa a conexão com o banco) |
| http://localhost:8000/api/docs/ | Swagger UI (aberto em DEBUG; fora dele exige login) |
| http://localhost:8000/admin/ | Admin do Django (usuários, convites e todos os dados financeiros) |

### Comandos do Makefile

| Comando | O que faz |
|---|---|
| `make setup` | `uv sync`, cria o `.env`, instala o pre-commit, sobe o Postgres, roda `migrate` e `createcachetable` |
| `make up` / `make down` | Sobe e para o Postgres local |
| `make up-api` | Sobe Postgres + API (http://localhost:8000) + worker + frontend com nginx (http://localhost:8080), todos com as **imagens de produção** |
| `make run` | `runserver` em http://localhost:8000 |
| `make worker` | Worker da fila (django-q2: sincronizações com a Pluggy e rotina diária) |
| `make sincronizar ARGS="..."` | Sincroniza agora as conexões com a Pluggy (`--email`, `--item`) |
| `make test` | Roda o pytest |
| `make lint` / `make format` | Roda o ruff (verificar / corrigir) |
| `make migrate` / `make makemigrations` | Aplica / gera migrations |
| `make superuser` | Cria um superusuário |
| `make convite ARGS="..."` | Gera um convite (veja abaixo) |
| `make shell` | Abre o shell do Django |
| `make front-install` | Instala as dependências do frontend (`pnpm install`) |
| `make front-dev` | Frontend em http://localhost:5173, com proxy de `/api` para o `make run` |
| `make front-test` | Testes do frontend (Vitest) |
| `make front-lint` | ESLint + Prettier + checagem de tipos do frontend |
| `make front-build` | Build de produção do frontend |
| `make front-gen-api` | Regenera os tipos da API no frontend a partir do OpenAPI do backend |

No modo `make up-api` a imagem roda com os settings de produção, mas o serviço `api` do `docker-compose.yml` define `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_SESSION_COOKIE_SECURE` e `DJANGO_CSRF_COOKIE_SECURE` como `False`. Assim tudo funciona em `http://localhost:8000`, inclusive o login no `/admin/`. Em produção essas três variáveis **não** devem ser definidas: o padrão é `True`.

---

## Frontend (PWA)

O app fica em `frontend/`. Ele é um PWA em React: no iPhone, abra o endereço no Safari e use **Compartilhar → Adicionar à Tela de Início**. Ele abre em tela cheia (`display: standalone`), respeita o notch e a barra de gestos, e o shell do app funciona offline.

**O que tem no app:**
- **Primeiro acesso:** contas manuais com saldo inicial, depois salário e contas fixas (opcional).
- **Início:** dashboard do mês.
- **Transações:** lista por dia com busca e filtros, edição, troca de categoria com sugestão de regra e opção de ignorar.
- **"+":** lançamento rápido.
- **Contas:** contas do mês (marcar como paga já lança o pagamento) e o cadastro de contas e receitas fixas.
- **Ajustes → Minhas contas.**
- **Análises** chega numa próxima versão.

A integração bancária (Pluggy) está desligada no app: os lançamentos são manuais.

**Requisitos:** Node 22 (`frontend/.nvmrc`; com nvm: `nvm use` dentro de `frontend/`) e pnpm. A versão do pnpm vem do `packageManager` do `package.json`; ative com `corepack enable`.

```bash
make front-install   # uma vez
make run             # API em :8000 (outro terminal)
make front-dev       # app em http://localhost:5173
```

Em dev, o Vite repassa `/api`, `/admin` e `/static` para `http://localhost:8000` (`VITE_API_PROXY` muda o destino). O navegador vê uma única origem, como em produção. Para testar no iPhone pela rede local, abra `http://<ip-do-pc>:5173`. O service worker só é ativado em HTTPS ou em `localhost`, então lá o app roda sem o modo offline.

**Tipos da API.** Os tipos TypeScript são gerados do OpenAPI do backend (drf-spectacular) com `openapi-typescript`:

```bash
make front-gen-api   # = pnpm --dir frontend gen:api
```

O comando gera `frontend/src/api/schema.yaml` e `frontend/src/api/schema.d.ts`, e os dois são versionados. **Mudou um serializer ou uma view? Rode o comando e commite o resultado.** O CI regenera os arquivos e falha se houver diferença.

**Sessão.** O login usa os endpoints JWT da API. O *access* (15 min) fica só em memória. O *refresh* (7 dias, com rotação e blacklist) fica no `localStorage`, e o app o renova sozinho. A renovação roda uma por vez, inclusive entre abas (`navigator.locks`), porque a rotação faz o refresh usado ir para a blacklist. Se o backend recusar o refresh, o app faz logout. Sem rede, a sessão é mantida.

> **Risco conhecido:** um XSS no app conseguiria ler o refresh no `localStorage`. A CSP estrita do nginx (sem `unsafe-inline`) reduz esse risco. **Melhoria planejada:** mover o refresh para um cookie `HttpOnly; Secure; SameSite=Strict` restrito a `/api/v1/auth/`. Isso é possível porque app e API estão na mesma origem.

---

## Convites (cadastro)

O registro (`POST /api/v1/auth/registro/`) só funciona com um código de convite válido, não expirado e ainda não usado. Se o convite tiver e-mail, só esse e-mail pode usá-lo.

**Pelo terminal:**

```bash
make convite                                        # qualquer e-mail, válido por 7 dias
make convite ARGS="--email amigo@exemplo.com --dias 3 --criado-por voce@exemplo.com"
# ou: uv run python manage.py criar_convite --help
```

**Pelo admin:** em `/admin/` → Contas → Convites → Adicionar. O código é gerado automaticamente.

**Em produção (Easypanel):** abra o console do serviço e rode `python manage.py criar_convite --email ...`.

---

## API (v1)

Todas as rotas de negócio ficam em `/api/v1/`. Para autenticar, envie `Authorization: Bearer <access>`.

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/v1/auth/registro/` | `{codigo, email, senha, nome?}` → `{usuario, access, refresh}` |
| POST | `/api/v1/auth/login/` | `{email, senha}` → `{access, refresh}` |
| POST | `/api/v1/auth/refresh/` | `{refresh}` → `{access, refresh}` (rotação: o refresh antigo deixa de valer) |
| POST | `/api/v1/auth/logout/` | `{refresh}` → 204 (refresh vai para a blacklist) |
| GET/PATCH | `/api/v1/me/` | Dados do usuário logado (só `nome` é editável) |
| GET | `/api/health/` | Status da API e do banco (sem autenticação) |

O login e o registro têm limite de requisições por IP (padrão: 5/min e 10/hora). Os contadores ficam no cache do banco (`DatabaseCache`), compartilhado entre os workers.

### Domínio financeiro

**Todos os valores são inteiros em centavos** (`valor_centavos`, `saldo_centavos`...). Cada usuário só enxerga e só referencia os próprios dados: recurso de outro usuário dá 404, e uma FK de outro usuário no body dá 400. As listas são paginadas (`?page=`, `?page_size=` até 200) e respondem `{count, next, previous, results}`.

| Rota | Descrição |
|---|---|
| `/api/v1/categorias/` | CRUD. Até 2 níveis (pai > subcategoria). Filtros: `tipo`, `ativa`, `categoria_pai`, `raiz`. Categoria em uso (transações, contas fixas ou subcategorias) dá 409: desative (`ativa=false`, vale também para as subcategorias) |
| `/api/v1/contas/` | CRUD de contas (corrente, poupança, cartão, carteira, outro). `saldo_centavos` é o saldo de hoje; cartão aceita `dia_fechamento` e `dia_vencimento`. Filtros: `tipo`, `ativa` |
| `GET /api/v1/contas/{id}/fatura/` | Próxima fatura do cartão (fechamento, vencimento, valor); 204 se não é cartão |
| `POST /api/v1/transferencias/` | Transferência entre contas próprias (pagar fatura = destino cartão): `{origem, destino, valor_centavos, data}` |
| `/api/v1/transacoes/` | CRUD. A criação devolve `alerta_orcamento` quando o lançamento faz a categoria passar de 80% ou 100% do orçamento. Filtros: `mes=AAAA-MM`, `conta`, `categoria` (inclui subcategorias), `sem_categoria`, `tipo`, `ignorada`, `busca` (descrição ou valor: `45,90`) |
| `POST/DELETE /api/v1/transacoes/{id}/dividir/` | Divide em partes `{"itens": [{categoria, valor_centavos, descricao?}]}` (soma = valor) / desfaz |
| `/api/v1/regras/` | CRUD de regras de categoria (`contem`, `comeca_com`, `igual`; sem acentos e sem caixa) |
| `POST /api/v1/regras/aplicar/` | Reaplica as regras nas transações sem categoria manual |
| `POST /api/v1/regras/previa/` | Quantas transações existentes uma regra pegaria (`{operador, valor, categoria?}`), sem gravar |
| `POST /api/v1/regras/reordenar/` | `{ids: [...]}` com todas as regras, da que vale primeiro para a última |
| `GET /api/v1/transacoes/exportar/?mes=AAAA-MM` | CSV (`;`, UTF-8 com BOM, valor com vírgula) do mês ou de `?inicio=&fim=` (até 5 anos) |
| `/api/v1/recorrencias/` | CRUD de contas e receitas fixas (e parcelados com `total_parcelas`) |
| `GET /api/v1/ocorrencias/?mes=AAAA-MM` | Contas e receitas do mês (gera as que faltam). Filtros: `status` (`prevista`, `paga`, `atrasada`, `agendada`), `tipo` |
| `POST /api/v1/ocorrencias/{id}/marcar-paga/` | `{transacao?, paga_em?}` |
| `POST /api/v1/ocorrencias/{id}/desmarcar/` | Volta para prevista (e não casa mais sozinha) |
| `/api/v1/orcamentos/` | CRUD de limites por categoria e mês. Filtros: `mes`, `categoria`. `repetir: true` copia o limite para os 11 meses seguintes sem orçamento |
| `GET /api/v1/dashboard/orcamentos/?mes=AAAA-MM` | Orçamentos do mês com o gasto realizado, o previsto, a faixa (normal, alerta ≥ 80%, estourado ≥ 100%) e `pode_estourar` |
| `GET /api/v1/dashboard/resumo/?mes=AAAA-MM` | Resumo do mês (saldo de hoje, receitas × despesas, `fim_do_mes` com o detalhamento, `proximos_meses`, gastos por categoria, orçamentos, alertas...) |
| `GET /api/v1/dashboard/fim-do-mes/?mes=AAAA-MM` | O que entrou no cálculo do fim do mês: agendadas, ocorrências previstas (e atrasadas), faturas |
| `GET /api/v1/dashboard/evolucao/?meses=6` | Receitas e despesas por mês (`ate=AAAA-MM` opcional) |
| `GET /api/v1/dashboard/analises/?periodo=mes&ate=AAAA-MM` | Análises do período (`mes`, `6meses` ou `ano`, que vai de janeiro até `ate`) comparado ao anterior: frase de resumo, gastos por categoria com a evolução de 12 meses, onde mais gasto, maiores gastos e assinaturas detectadas. Só o realizado (sem agendadas) |

Regras que valem para o app inteiro:

- **Saldo:** nas contas manuais (sem Pluggy), o saldo de hoje é o saldo inicial (a âncora) mais as transações até hoje. Uma transação com data futura é **agendada**: entra na previsão, mas só mexe no saldo quando a data chega.
- **Fim do mês:** o saldo de hoje mais o que ainda vai entrar, menos o que ainda vai sair até o fim do mês (agendadas, contas e receitas fixas, faturas no vencimento e atrasadas de meses anteriores). Meses futuros acumulam os anteriores; meses passados mostram o saldo real.
- **Pagar fatura:** use `POST /transferencias/` (ou o botão no app). A saída na corrente e a entrada no cartão ficam ligadas e ignoradas; o cartão sai da conta só quando a fatura é paga.
- **Ignorada:** a transação fica fora de receitas e despesas, mas continua mexendo no saldo. Use para transferências entre contas próprias e para o **pagamento da fatura do cartão na conta corrente**: os gastos já contam no cartão, então sem `ignorada` a despesa conta duas vezes. O dashboard devolve um alerta (`alertas`) quando acha uma saída na corrente com "fatura" ou "cartão" na descrição e sem `ignorada`.
- **Gasto realizado × previsto:** no resumo, o realizado são as saídas até hoje (menos estornos) mais as contas fixas marcadas como pagas sem lançamento; o previsto são as agendadas do mês e as contas fixas ainda não pagas (mês passado só tem realizado). Os gastos por categoria e os orçamentos trazem as duas partes.
- **Estorno:** uma entrada com categoria de gasto (ex.: compra devolvida) abate o gasto da categoria, os orçamentos e as despesas do mês. Ela não conta como receita.
- **Ocorrências:** são geradas a partir das recorrências na primeira vez que um mês é consultado (o marcador `MesPreparado` evita escrever no banco nas leituras seguintes), ao criar ou editar uma recorrência (que se aplica a todos os meses já preparados) e pela rotina diária do worker (3h: mês atual e os 3 seguintes). Elas são casadas sozinhas com transações de valor ±10% e data até 5 dias antes ou depois do vencimento. "Atrasada" é calculado: prevista com vencimento antes de hoje.
- **Categorias padrão:** são criadas no registro. Para um usuário que já existia, rode `python manage.py criar_categorias_padrao <email>`.

- **Transações do banco:** o campo `status` vale `postada` ou `pendente` (ainda não compensada: compra na fatura aberta, agendamento). As pendentes entram nas somas; o frontend mostra o selo "pendente". `removida_na_origem_em` preenchido = a transação sumiu da Pluggy (veja abaixo).

Comandos de gestão:

```bash
uv run python manage.py criar_categorias_padrao voce@exemplo.com   # idempotente
uv run python manage.py gerar_ocorrencias --mes 2026-12 [--email voce@exemplo.com]
uv run python manage.py verificar_rls                              # confere o RLS (abaixo)
uv run python manage.py diagnosticar_latencia                      # latência e custo (abaixo)
```

### Bancos (Meu Pluggy)

As transações vêm do banco pelo **Meu Pluggy** ([meu.pluggy.ai](https://meu.pluggy.ai)), via Open Finance. O app usa **uma** aplicação da Pluggy (`PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET`, só no backend). Cada usuário conecta os próprios bancos no Meu Pluggy e autoriza o nosso app no Pluggy Connect, escolhendo o conector **Meu Pluggy**. Isso gera **um item por banco**, que vira uma `ConexaoPluggy`.

> **Trava por usuário (`pode_conectar_banco`):** só usuários com esse campo ligado (no admin, em *Usuários*) podem conectar banco. O padrão é `False`; superusuários já nascem com `True`. **Motivo:** a documentação da Pluggy descreve o Meu Pluggy como gratuito para *"ler seus próprios dados"*. Liberar para amigos e família depende de a Pluggy confirmar que pode haver uso por terceiros (e talvez de uma aplicação de produção paga). O resto do app funciona normalmente sem banco conectado.

| Rota | Descrição |
|---|---|
| `POST /api/v1/bancos/connect-token/` | Token para abrir o Pluggy Connect (vale 30 min). 403 sem `pode_conectar_banco` |
| `GET /api/v1/bancos/conexoes/` | Bancos conectados |
| `POST /api/v1/bancos/conexoes/` | `{item_id}` (o `item.id` do `onSuccess` do widget): valida na Pluggy, cria a conexão e enfileira a 1ª sincronização. Item de outro usuário → 409 |
| `GET /api/v1/bancos/conexoes/{id}/` | Detalhe com as contas e o último log de sincronização |
| `DELETE /api/v1/bancos/conexoes/{id}/` | Remove o item na Pluggy. As contas viram manuais; com `?apagar_dados=true`, contas e transações importadas são apagadas |
| `POST /api/v1/bancos/conexoes/{id}/sincronizar/` | Sincroniza em segundo plano (1 vez a cada 10 min por conexão; senão 429) |
| `GET/PUT /api/v1/bancos/mapeamentos-categoria/{id}/` | Categoria da Pluggy → sua categoria (`{categoria}`). Ao trocar, recategoriza as importadas sem categoria manual |
| `POST /api/v1/bancos/webhook/<PLUGGY_WEBHOOK_SECRET>/` | Webhook da Pluggy (público, protegido pelo segredo no path e pela assinatura HMAC) |
| `GET /bancos/conectar/` | Página de teste do widget (só `DEBUG` ou superusuário logado no admin) |

**Como a sincronização funciona** (`apps/bancos/services/sincronizar.py`):

- **Quando roda:** pela rotina diária às 4h (django-q2; o agendamento é criado pela migration); pelo webhook da Pluggy, quando o Meu Pluggy atualiza (a cada 24 h); e manualmente. O dashboard expõe `ultima_sincronizacao` e `conexoes_bancarias`, e o frontend decide se pede uma sincronização manual. **Itens do Meu Pluggy não aceitam atualização forçada** (sem `PATCH`): o manual só relê o que a Pluggy já tem.
- **Janela:** na primeira vez de cada conta, `PLUGGY_DIAS_PRIMEIRA_SYNC` dias (365); depois, a partir da última sincronização completa menos 7 dias.
- **Upsert:** pelo `pluggy_transaction_id`, de forma idempotente. A sincronização nunca sobrescreve a categoria manual, a `ignorada` escolhida pelo usuário, a observação ou a descrição editada.
- **Valores e sentido:** tudo em centavos inteiros. No cartão, valor positivo é gasto e negativo é pagamento ou estorno; na corrente, vale o `type` (`DEBIT`/`CREDIT`). Compras internacionais usam `amountInAccountCurrency`.
- **Categoria:** primeiro as regras do usuário; sem regra, o mapeamento da categoria da Pluggy (os padrões casam pelo nome com as categorias padrão); sem mapeamento, fica sem categoria. A categorização da Pluggy pode virar recurso pago: com `category` nulo, tudo segue funcionando.
- **Ignoradas automáticas:** pagamento de fatura (categoria "Credit card payment" ou `operationType` `PAGAMENTO_FATURA`) e transferência para o mesmo titular ("Same person transfer"). O alerta de fatura do dashboard vira exceção.
- **Transações que sumiram:** só o evento `transactions/deleted` apaga, e só o que não tem intervenção do usuário (categoria ou `ignorada` manual, observação, divisão). O que só sumiu da janela consultada **nunca** é apagado: ganha `removida_na_origem_em` e, sem intervenção, `ignorada`. Isso só acontece se a conta foi lida inteira, e nunca se mais de 20% da janela sumir de uma vez (nesse caso o log fica `parcial`).
- **Erros:** um erro numa conta não aborta as outras. Tudo fica em `SincronizacaoLog` (admin e `GET conexoes/{id}/`), sem descrições nem valores. Um `401 CLIENT_SECRET_EXPIRED` fica marcado no log e vira alerta para superusuários, sem novas tentativas.

**Configurar a Pluggy (uma vez):**

1. No [Dashboard da Pluggy](https://dashboard.pluggy.ai), em *Applications*, pegue o `client_id` e o `client_secret` da aplicação. Coloque em `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET` e a data de hoje em `PLUGGY_CLIENT_SECRET_CRIADO_EM`. O segredo vale 180 dias.
2. Adicione o conector **Meu Pluggy** à lista de conectores da aplicação (veja o [README do meu-pluggy](https://github.com/pluggyai/meu-pluggy)).
3. Webhook: gere `PLUGGY_WEBHOOK_SECRET` (`uv run python -c "import secrets; print(secrets.token_urlsafe(48))"`) e defina `API_URL_PUBLICA=https://api.seudominio.com.br`. O connect token já manda a URL `https://api.seudominio.com.br/api/v1/bancos/webhook/<segredo>/`. Em *Applications → Configure → Webhooks*, cadastre a mesma URL (evento `all`) e clique em **Generate signing secret**; o valor `whsec_...` vai em `PLUGGY_WEBHOOK_SIGNING_SECRET` (aí a assinatura passa a ser obrigatória).

**Vincular o meu item** (enquanto o PWA não existe):

- **Pela página de teste:** entre no `/admin/` e abra `/bancos/conectar/`. Clique em *Abrir o Pluggy Connect*, escolha **Meu Pluggy** e autorize (uma vez por banco). O item é vinculado sozinho.
- **Pelo comando:** se o item foi criado fora do app (ex.: aplicação demo do Dashboard), rode `python manage.py vincular_item_pluggy voce@exemplo.com <item_id>`.
- **Para conferir:** `python manage.py sincronizar_pluggy --email voce@exemplo.com` sincroniza na hora, sem a fila, e mostra o resultado.

Comandos:

```bash
uv run python manage.py vincular_item_pluggy voce@exemplo.com <item_id>
uv run python manage.py sincronizar_pluggy [--email voce@exemplo.com] [--item <item_id>]
uv run python manage.py agendar_sincronizacao   # recria o agendamento diário (idempotente)
make worker                                      # worker da fila (qcluster) em dev
```

---

## Variáveis de ambiente

Veja o [`.env.example`](.env.example), que documenta todas. As principais:

| Variável | Obrigatória | Exemplo / padrão | Para quê |
|---|---|---|---|
| `DJANGO_SECRET_KEY` | **sim** | chave aleatória longa | Assinatura de sessões e JWT |
| `DATABASE_URL` | **sim** | veja abaixo | Conexão com o Postgres |
| `DJANGO_SETTINGS_MODULE` | não | `config.settings.prod` (padrão na imagem Docker) | `dev`, `prod` ou `test` |
| `DJANGO_ALLOWED_HOSTS` | **sim em prod** | `app.seudominio.com.br` | Hosts aceitos (o domínio do app, que faz proxy para a API) |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | sim em prod | `https://app.seudominio.com.br` | Necessário para o login no `/admin/` |
| `CORS_ALLOWED_ORIGINS` | não | vazio em prod | Só para outra origem chamar a API. O PWA usa a mesma origem; em dev, `http://localhost:5173` |
| `DB_CONN_MAX_AGE` | não | `60` | Reuso de conexões (segundos) |
| `DB_DISABLE_SERVER_SIDE_CURSORS` | não | `False` | `True` só no Transaction pooler |
| `JWT_ACCESS_MINUTOS` / `JWT_REFRESH_DIAS` | não | `15` / `7` | Validade dos tokens |
| `JWT_SIGNING_KEY` | não | padrão: `DJANGO_SECRET_KEY` | Chave própria para os JWT |
| `THROTTLE_LOGIN` / `THROTTLE_REGISTRO` | não | `5/min` / `10/hour` | Limites por IP |
| `DRF_NUM_PROXIES` | **sim em prod** | `2` (Traefik + nginx do app) | Proxies confiáveis na frente, para pegar o IP real no throttling |
| `GUNICORN_WORKERS` | não | `2` em prod (padrão do código: `min(2×CPU+1, 4)`) | Processos do gunicorn |
| `GUNICORN_THREADS` | não | `4` em prod (padrão do código: `1`) | Threads por processo (> 1 usa o worker `gthread`); cada thread tem a sua conexão com o banco |
| `RODAR_MIGRATIONS` | não | `true` | `migrate` + `createcachetable` ao subir |
| `DJANGO_SECURE_SSL_REDIRECT` | não | `True` | Redireciona HTTP → HTTPS (`False` só localmente) |
| `DJANGO_SESSION_COOKIE_SECURE` / `DJANGO_CSRF_COOKIE_SECURE` | não | `True` / `True` | Cookies só via HTTPS (`False` só localmente) |
| `DJANGO_SECURE_HSTS_SECONDS` | não | `2592000` (30 dias) | HSTS |
| `DJANGO_LOG_LEVEL` | não | `INFO` | Nível de log (JSON no stdout em prod) |
| `LOG_REQUISICAO_LENTA_MS` | não | `500` | Requisições acima disto (ms) são logadas como lentas (rota, queries, tempo de banco; sem dados do usuário) |
| `GIT_SHA` | não (automático) | hash do commit | Exposto no `/api/health/` como `versao`. O Easypanel passa como build arg; não defina à mão |
| `PLUGGY_CLIENT_ID` / `PLUGGY_CLIENT_SECRET` | sim, para bancos | Dashboard da Pluggy → *Applications* | Credenciais da aplicação Pluggy (só backend) |
| `PLUGGY_CLIENT_SECRET_CRIADO_EM` | recomendada | `2026-11-28` | Data de criação do secret (vale 180 dias); avisa 15 dias antes |
| `PLUGGY_API_URL` | não | `https://api.pluggy.ai` | URL da API |
| `PLUGGY_TIMEOUT` | não | `20` | Timeout (s) por chamada |
| `PLUGGY_WEBHOOK_SECRET` | sim, para o webhook | `token_urlsafe(48)` | Segredo no path da URL do webhook; vazio = webhook desligado |
| `PLUGGY_WEBHOOK_SIGNING_SECRET` | recomendada | `whsec_...` (Dashboard → *Webhooks* → *Generate signing secret*) | Torna obrigatória a assinatura `X-Pluggy-Signature` |
| `API_URL_PUBLICA` | sim em prod | `https://app.seudominio.com.br` | Monta a URL do webhook no connect token (a API é acessada pelo domínio do app) |
| `PLUGGY_DIAS_PRIMEIRA_SYNC` | não | `365` | Dias buscados na primeira sincronização de cada conta |
| `Q_WORKERS` / `Q_POLL` / `Q_TIMEOUT` | não | `1` / `5` / `600` | Worker da fila: processos, intervalo de polling (s), tempo máximo de tarefa (s) |
| `BACKUP_S3_ENDPOINT` / `BACKUP_S3_BUCKET` | sim, para o backup (só no worker) | `https://<conta>.r2.cloudflarestorage.com` / `financeiro-backups` | Bucket compatível com S3 (R2, B2, AWS). Sem as variáveis `BACKUP_*`, o backup fica desligado |
| `BACKUP_S3_ACCESS_KEY_ID` / `BACKUP_S3_SECRET_ACCESS_KEY` | sim, para o backup | token do R2 (*Object Read & Write* no bucket) | Credenciais do bucket |
| `BACKUP_S3_REGION` | não | `auto` | R2: `auto`; AWS/B2: a região do bucket |
| `BACKUP_CHAVE_CRIPTOGRAFIA` | sim, para o backup | `age1...` | Chave **pública** do age. A privada fica só com o dono ([docs/backup.md](docs/backup.md)) |

### `DATABASE_URL` do Supabase

Use o **Session pooler** (porta **5432**), sempre com `sslmode=require`. Ele fica em Supabase → seu projeto → **Connect** → *Session pooler*:

```
postgres://postgres.<ref-do-projeto>:<senha>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require
```

Se a senha tiver caracteres especiais (`@`, `:`, `/`, `#`...), codifique-os em URL (ex.: `@` → `%40`).

O projeto fica em **São Paulo (`sa-east-1`)**, perto da VPS: cada query paga a ida e volta até o banco. Para mudar de projeto ou de região, siga o roteiro [docs/migracao-banco-sp.md](docs/migracao-banco-sp.md). Ele usa `scripts/migrar_banco.sh`, que copia o `public` com conferência e pode ser testado localmente com `scripts/testar_migracao_local.sh`.

> **Transaction pooler (porta 6543):** se um dia for usado, é obrigatório definir `DB_DISABLE_SERVER_SIDE_CURSORS=True` e `DB_CONN_MAX_AGE=0`.

Usamos o Supabase **apenas como Postgres**: nada de Supabase Auth, Storage ou supabase-py.

### Data API do Supabase bloqueada (RLS)

O Supabase publica automaticamente as tabelas do schema `public` numa API REST (PostgREST) acessível com a chave `anon`. Para que ninguém leia nada por ali, **toda tabela do `public` tem Row Level Security ligado e nenhuma policy**. Isso vale para as tabelas do projeto, do Django (auth, admin, sessions, contenttypes, `django_migrations`), do simplejwt (`token_blacklist_*`) e do cache (`django_cache`).

- **Como:** um sinal `post_migrate` (`apps/core/rls.py`) roda a cada `migrate`. Ele garante a tabela de cache e liga o RLS nas tabelas que ainda não têm. Tabelas novas ficam cobertas sozinhas no próximo deploy.
- **Por que o Django continua funcionando:** ele conecta com o dono das tabelas (o papel `postgres` do Session pooler, o mesmo que rodou o `migrate`), e o RLS **não se aplica ao dono** enquanto não houver `FORCE ROW LEVEL SECURITY`. **Nunca use FORCE.**
- **Conferir:** `python manage.py verificar_rls` mostra o usuário do banco e, por tabela, o dono e o RLS. O comando falha se alguma tabela estiver sem RLS, com FORCE ou com outro dono. Um teste no CI também falha se alguma tabela ficar sem RLS.
- **Recomendado:** mantenha a **Data API desligada** no painel do Supabase (*Project Settings → Data API*). O RLS é a segunda camada, caso ela seja ligada por engano.

---

## Deploy no Easypanel

A imagem é construída a partir do `Dockerfile` (multi-stage, roda com usuário não root, faz `collectstatic` no build e escuta na porta 8000). Ao subir, o entrypoint roda `migrate` e `createcachetable`; para desligar, use `RODAR_MIGRATIONS=false`.

1. **Criar o serviço:** no projeto do Easypanel, *+ Service* → **App**.
2. **Fonte:** *Source* → **GitHub** → repositório `joaovictorSsouza/financeiro_saas`, branch `main`.
3. **Build:** *Build* → **Dockerfile**, com caminho `Dockerfile`.
4. **Variáveis:** em *Environment*, cole as variáveis (veja o checklist abaixo).
5. **Domínio:** em *Domains*, adicione `api.seudominio.com.br` com HTTPS ligado, apontando para a **porta 8000** do container.
6. **Primeiro deploy:** clique em *Deploy* e acompanhe os logs (os seguintes saem do CI; veja [Deploy contínuo](#deploy-contínuo)). Você deve ver `Aplicando migrations...` e depois o gunicorn em `Listening at: http://0.0.0.0:8000`.
7. **Teste:** abra `https://api.seudominio.com.br/api/health/`. A resposta esperada é `{"status": "ok", "banco": "ok", "versao": "<sha do commit>"}`.
8. **Superusuário:** no *Console* do serviço, rode `python manage.py createsuperuser`.
9. **Primeiro convite:** no mesmo console, rode `python manage.py criar_convite --email voce@exemplo.com`.
10. **Categorias padrão** para usuários criados fora do registro (ex.: o superusuário): `python manage.py criar_categorias_padrao voce@exemplo.com`.
11. **RLS:** `python manage.py verificar_rls` deve terminar com "Todas as tabelas do public têm RLS.".

Checklist de variáveis para o Easypanel:

```env
DJANGO_SECRET_KEY=<gere uma chave aleatória longa>
DATABASE_URL=postgres://postgres.<ref>:<senha>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require
DJANGO_ALLOWED_HOSTS=app.seudominio.com.br
DJANGO_CSRF_TRUSTED_ORIGINS=https://app.seudominio.com.br
DRF_NUM_PROXIES=2
GUNICORN_WORKERS=2
GUNICORN_THREADS=4
DB_CONN_MAX_AGE=60
```

Para os bancos (Pluggy), acrescente:

```env
PLUGGY_CLIENT_ID=<Dashboard da Pluggy>
PLUGGY_CLIENT_SECRET=<Dashboard da Pluggy>
PLUGGY_CLIENT_SECRET_CRIADO_EM=AAAA-MM-DD
PLUGGY_WEBHOOK_SECRET=<token_urlsafe(48)>
PLUGGY_WEBHOOK_SIGNING_SECRET=whsec_...
API_URL_PUBLICA=https://app.seudominio.com.br
```

O restante tem padrão seguro em `config/settings/prod.py`.

> Os valores acima já supõem o frontend no ar, com a API acessada **só** pelo nginx do app (veja a seção [Frontend](#frontend-nginx-mesma-origem)). Antes do frontend, a API tinha domínio próprio (`api.seudominio.com.br`) e `DRF_NUM_PROXIES=1`.

### Frontend (nginx, mesma origem)

O frontend é um terceiro serviço, construído a partir de `frontend/Dockerfile`: o build roda com Node e o app é servido pelo nginx sem root, na porta **8080**. O nginx também faz proxy de `/api/`, `/admin/` e `/static/` para a API pela rede interna do Easypanel. App e API ficam na **mesma origem** (`https://app.seudominio.com.br`), sem CORS.

```
iPhone ──https──▶ Traefik (Easypanel, TLS) ──▶ nginx do app :8080 ──┬─▶ arquivos do PWA
                                                                    └─▶ /api /admin /static ──▶ API :8000
```

1. *+ Service* → **App** → nome `front` (ou outro).
2. *Source* → **GitHub** → mesmo repositório, branch `main`, **Build Path `/frontend`**.
3. *Build* → **Dockerfile**, com caminho `Dockerfile` (relativo ao Build Path).
4. *Environment*: `API_UPSTREAM=http://<projeto>_<serviço-da-api>:8000`. O nome interno aparece na aba do serviço da API no Easypanel (ex.: `financeiro_api`). `NGINX_RESOLVER` tem o padrão `127.0.0.11`, o DNS interno do Docker.
5. *Domains*: `app.seudominio.com.br`, HTTPS ligado, **porta 8080**.
6. Deixe o Auto Deploy desligado e copie o *Deployment Trigger* para o segredo `EASYPANEL_FRONTEND_DEPLOY_WEBHOOK` do GitHub. Crie a variável de repositório `FRONTEND_URL=https://app.seudominio.com.br`.
7. Ajuste as variáveis da API (`DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `DRF_NUM_PROXIES=2`, `API_URL_PUBLICA`) e faça o deploy dela.
8. Valide: `https://app.seudominio.com.br/versao.json`, `https://app.seudominio.com.br/api/health/`, login no app e no `/admin/`.
9. **Depois de validar, remova o domínio público do serviço da API.** Com `DRF_NUM_PROXIES=2`, o Django pega o IP do cliente na penúltima posição do `X-Forwarded-For`. Pelo domínio direto da API só há um proxy (o Traefik) na frente. Se ele repassar o `X-Forwarded-For` enviado pelo cliente, a penúltima posição vira um valor escolhido pelo cliente. Assim seria possível falsificar o IP e driblar o throttling do login e do registro. Pelo nginx do app, o cabeçalho sempre chega com as duas entradas confiáveis.

O que o nginx faz (`frontend/nginx/`):

- **Rotas do SPA:** fallback para `index.html`.
- **Cache:** `/assets/*` (nome com hash) com cache de 1 ano e `immutable`; `index.html`, `sw.js`, `manifest.webmanifest` e `versao.json` sem cache.
- **Proxy:** repassa `Host`, `X-Forwarded-For` (acrescentando o IP do Traefik) e `X-Forwarded-Proto`. O `X-Forwarded-Proto` vem do Traefik (`https`), e não do `$scheme` interno (`http`); sem isso, o `SECURE_SSL_REDIRECT` entraria em loop.
- **Cabeçalhos de segurança nas rotas do app:** CSP só com `'self'` (sem `unsafe-inline`), `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, COOP e HSTS. O `/admin/` e a API mantêm os cabeçalhos do Django.
- **Versão:** `/versao.json` devolve o commit do build (`GIT_SHA`, passado como build arg pelo Easypanel, como no backend).

### Worker da fila (django-q2)

As sincronizações e a rotina diária rodam num **segundo serviço**, com a mesma imagem. A fila usa o próprio Postgres como broker (tabelas `django_q_*`, com RLS), sem Redis.

1. No projeto do Easypanel: *+ Service* → **App** → nome `worker`, com a mesma fonte (GitHub, `main`) e o mesmo build (**Dockerfile**).
2. Em *Deploy* → **Command**, coloque `python manage.py qcluster`.
3. Em *Environment*, copie as mesmas variáveis da API e acrescente `RODAR_MIGRATIONS=false` (quem migra é a API).
4. Não precisa de domínio nem de porta. Deixe o Auto Deploy desligado, como na API.
5. Copie o *Deployment Trigger* do worker para o segredo `EASYPANEL_WORKER_DEPLOY_WEBHOOK` do GitHub. O CD atualiza o worker sempre depois da API (veja [Deploy contínuo](#deploy-contínuo)).

**Conexões com o banco** (Session pooler do Supabase), por padrão:

| Processo | Conexões |
|---|---|
| API: gunicorn (`GUNICORN_WORKERS=2` × `GUNICORN_THREADS=4`) | até 8 |
| Worker: sentinela/agendador + pusher + monitor + `Q_WORKERS=1` | cerca de 4 |
| Console (`manage.py ...`) ou `migrate` do deploy, quando rodando | 1 |
| `pg_dump` do backup diário (3h, por alguns segundos) | 1 |
| **Total** | **até 13 (14 durante o backup)** |

**Cabe no plano gratuito do Supabase?** Sim, com folga pequena. No **Session pooler** (porta 5432) cada conexão do cliente ocupa uma conexão do pool enquanto estiver aberta, então o limite que vale é o **Pool Size** do projeto, e não as 200 conexões de cliente do pooler nem as 60 diretas do compute Nano (gratuito). No Nano o Pool Size costuma ser 15 (13 ≤ 15), mas a documentação não fixa esse número: antes de mudar as threads, confira o valor em Supabase → *Database* → *Settings* → *Connection pooling* (*Pool Size*). Se estiver menor que 13, use `GUNICORN_THREADS=3` (6 + 4 + 1 = 11).

Por que threads: o Início dispara umas 6 requisições em paralelo. Com 3 workers síncronos, metade esperava na fila. Com 2 × 4, as 8 são atendidas ao mesmo tempo, gastando a mesma memória de 2 processos. As conexões são reaproveitadas entre requisições (`DB_CONN_MAX_AGE=60`, com `CONN_HEALTH_CHECKS`), uma por thread. Com o polling a cada 5 s (`Q_POLL`), o worker faz uma consulta leve na fila a cada 5 segundos. Se faltar conexão (erro `max clients reached`), reduza `GUNICORN_THREADS` antes de mexer no worker.

### Backup diário do banco

Todo dia às 3h, o worker faz o `pg_dump` do `public`, criptografa com **age** (só a chave **pública** fica no servidor) e envia para um bucket S3 (Cloudflare R2). A retenção mantém os 30 mais recentes e o primeiro de cada mês por 12 meses. Se passar de 36 h sem backup, o Início avisa os superusuários. O passo a passo está em [docs/backup.md](docs/backup.md):

1. criar o bucket e o token no R2;
2. gerar o par de chaves no WSL;
3. guardar a chave privada;
4. colocar as variáveis `BACKUP_*` no worker;
5. fazer o primeiro backup (`python manage.py fazer_backup` no Console do worker);
6. testar a restauração (`scripts/restaurar_backup.sh`).

### Diagnóstico de latência

No console da API, rode `python manage.py diagnosticar_latencia`. Ele mostra:

- a região do banco (só a região, nunca a URL), `CONN_MAX_AGE`, `CONN_HEALTH_CHECKS` e as variáveis do gunicorn;
- o tempo de uma conexão nova (TCP + TLS + autenticação);
- o `SELECT 1` 10 vezes (mínimo, média e máximo), que é a ida e volta até o banco;
- se a conexão é reaproveitada entre duas requisições (compara o `pg_backend_pid()`);
- o tempo total, o tempo de banco e o número de queries de resumo, evolução, transações, ocorrências e contas para o primeiro usuário, sem imprimir dados.

Toda resposta da API tem o header `Server-Timing` (`total`, `db` e o número de queries), que dá para ver no Web Inspector do Safari. As requisições acima de `LOG_REQUISICAO_LENTA_MS` aparecem no log como "Requisição lenta", com a rota (sem ids nem query string), o status, os tempos e as queries.

**O que o código não resolve:** cada query paga a ida e volta inteira entre a VPS e o Supabase. Com o banco em outra região (ex.: VPS no Brasil e Supabase em `us-east-1`, cerca de 120 ms), 11 queries custam uns 1,3 s, por melhor que seja o código. A solução é colocar os dois na mesma região (Supabase em `sa-east-1` ou a VPS perto do banco). O mínimo do `SELECT 1` do diagnóstico mostra esse custo.

O Swagger em produção (`/api/docs/`) exige login: entre primeiro em `/admin/` e depois abra `/api/docs/`.

### Deploy contínuo

O deploy em produção é automático e **só acontece pela main com o CI verde**:

```
PR → CI (filtrado por caminho) → merge na main → CI de novo na main
   ├─ backend mudou  → job deploy: webhook da API → build + migrate → espera o /api/health/ com o SHA novo
   │                   → webhook do worker (sempre depois da API, com o banco já migrado)
   └─ frontend mudou → job deploy-frontend (depois do deploy da API, se ela também mudou)
                       → webhook do frontend → espera o /versao.json com o SHA novo
```

- **Filtro por caminho** (job `mudancas`, com `dorny/paths-filter`): mudanças só em `frontend/` rodam `front-lint`, `front-test` e `front-build`, e não os jobs do backend. Mudanças no resto do repositório (fora `docs/` e os `.md` da raiz) rodam `lint`, `test` e `docker`, e não os do frontend. O job `api-schema` (tipos da API atualizados) roda nos dois casos. Jobs pulados aparecem como *skipped*, o que conta como aprovado na proteção de branch.
- O job `deploy` fica no mesmo workflow (`.github/workflows/ci.yml`), com `needs: [mudancas, lint, test, docker, api-schema]` e `if` restrito a `push` na `main` com mudança no backend. Em PR e em outras branches ele não roda.
- Usa o environment `production` e `concurrency: deploy-production` (um deploy por vez; um push novo espera o atual terminar, sem cancelar).
- Chama o *Deployment Trigger* do Easypanel (segredo `EASYPANEL_DEPLOY_WEBHOOK`) com `curl --fail`, timeout e retry. A URL nunca é impressa.
- **Verificação:** o Easypanel passa `GIT_SHA` como build arg nos builds por Dockerfile; o `Dockerfile` grava esse valor em `ENV GIT_SHA`, e o `/api/health/` o devolve em `versao`. O job consulta `${FRONTEND_URL}/api/health/`, passando pelo nginx do app (ou `HEALTHCHECK_URL`, se `FRONTEND_URL` não existir), a cada 15 s por até 10 minutos e só passa quando `status` é `ok` e `versao` é o SHA do commit que disparou o deploy. Se nesse meio tempo a main andou e já está no ar um commit mais novo que contém este, o job também passa.
- **Worker:** só depois que o health confirmou a versão nova da API (ou seja, depois das migrations), o job chama o *Deployment Trigger* do serviço `worker` (segredo `EASYPANEL_WORKER_DEPLOY_WEBHOOK`), com o mesmo cuidado: `curl --fail`, timeout, retry e URL nunca impressa. O worker não tem health HTTP, então o job só registra que o deploy foi disparado. Sem o segredo, o passo é pulado com um aviso e o job não falha.
- **Frontend:** o job `deploy-frontend` roda em push na `main` com mudança em `frontend/`, depois de `front-lint`, `front-test`, `front-build` e `api-schema` verdes. Se o backend também mudou, ele espera o job `deploy` terminar, ou seja, a API nova no ar. Ele chama o segredo `EASYPANEL_FRONTEND_DEPLOY_WEBHOOK` (`curl --fail`, retry, URL nunca impressa; sem o segredo, pula com aviso) e espera `${FRONTEND_URL}/versao.json` responder com o SHA do commit, por até 10 minutos.
- O **Auto Deploy do Easypanel fica desligado** em todos os serviços: quem dispara o deploy é o CI. Deploy manual pelo painel continua possível em emergência, mas o caminho normal é o merge na main.

---

## Testes e qualidade

```bash
make test      # pytest (precisa do Postgres: make up)
make lint      # ruff check + ruff format --check
uv run pytest --cov   # com cobertura
```

Frontend:

```bash
make front-test   # Vitest + Testing Library
make front-lint   # ESLint + Prettier + tsc
```

O CI (GitHub Actions) roda em todo push e PR, filtrado por caminho. No backend: ruff, pytest contra Postgres 17, checagem de migrations pendentes e o build da imagem Docker. No frontend: lint, tipos, testes, build da imagem nginx e `nginx -t`. Nos dois: a checagem dos tipos da API. Em push na `main`, com tudo verde, roda também o deploy (veja [Deploy contínuo](#deploy-contínuo)).

---

## Estrutura

```
apps/
  core/       ModeloBase (UUID + timestamps), health check, permissões, bases de API, RLS
  accounts/   Usuario (login por e-mail), Convite, registro, JWT, /me
  financas/   Categorias, contas, transações, regras, recorrências, ocorrências, orçamentos
    services/   Regras de negócio (transacoes, regras, ocorrencias, casamento, categorias)
  dashboard/  Leitura agregada (resumo e evolução), sem models
  bancos/     Integração Pluggy (Meu Pluggy): conexões, sincronização, webhook, fila
    pluggy/     Cliente HTTP da API da Pluggy (httpx)
    services/   sincronizar, conexoes, categorias, conversao, webhook, segredo
config/
  settings/   base.py, dev.py, prod.py, test.py
  api_v1.py   Rotas /api/v1/
  gunicorn.conf.py
docker/entrypoint.sh
frontend/     PWA em React (Vite + TypeScript); imagem própria com nginx
  src/api/      Cliente tipado e tipos gerados do OpenAPI (schema.yaml, schema.d.ts)
  src/auth/     Sessão JWT (renovação única), contexto e rotas protegidas
  src/ui/       Design system (botão, cartão, campo de valor, lista, abas, estados...)
  src/lib/      Dinheiro (centavos), datas e mês de referência
  src/telas/    Telas
  nginx/        Configuração do nginx (SPA, proxy da API, cabeçalhos de segurança)
docs/design/  Telas de referência do design
```
