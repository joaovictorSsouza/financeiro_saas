# Migração do banco para São Paulo (sa-east-1)

Este roteiro tira o banco do projeto do Supabase nos EUA e o leva para um projeto novo em São Paulo, perto da VPS. Cada query paga a ida e volta até o banco, então a região pesa mais que qualquer otimização de código (veja `manage.py diagnosticar_latencia`).

**O que é copiado:** o schema `public` inteiro, com estrutura e dados. Isso inclui usuários, transações, contas, recorrências, ocorrências, o agendamento do django-q, o cache, os tokens emitidos e o histórico de migrations. O `DJANGO_SECRET_KEY` não muda, então as sessões continuam valendo e você segue logado no app.

**Quanto tempo leva:** cerca de 20 minutos, com o app fora do ar por uns 10.

O script `scripts/migrar_banco.sh` faz a cópia com conferência:

1. confere que o `public` do destino está vazio;
2. faz o dump sem owner e sem privilégios e restaura numa transação só;
3. ajusta as sequences;
4. revoga `anon`/`authenticated`;
5. confere o RLS, as permissões e a contagem de linhas de cada tabela.

Ele usa a imagem `postgres:17` e não instala nada no WSL. As URLs nunca são impressas.

## 0. Antes de começar

- O Docker precisa estar rodando no WSL (`docker info`).
- O repositório precisa estar atualizado no WSL: `git checkout main && git pull`, depois do merge do PR que trouxe este roteiro. **Faça o merge e espere o deploy terminar antes de começar.** O PR mexe em `scripts/`, que o CI conta como backend, e o merge dispara o deploy da API e do worker. Um deploy no meio da migração religaria os serviços.
- Tenha à mão a `DATABASE_URL` atual, que está no Easypanel, no serviço da API, em *Environment*.

## 1. Criar o projeto novo

1. No Supabase, crie um projeto **novo** na região **South America (São Paulo) – sa-east-1**. Gere uma senha forte e guarde-a no gerenciador de senhas.
2. **Desligue a Data API** do projeto novo. Se o formulário de criação tiver a opção *Enable Data API*, desmarque-a. Senão, depois de criado, vá em *Project Settings → Data API* (em algumas versões do painel, *Integrations → Data API*) e desligue *Enable Data API*. O app não usa a Data API: o Django conecta direto no Postgres.
3. Confira a versão: *Project Settings → Infrastructure* deve mostrar Postgres 17.
4. Confira o **Pool Size**: *Database → Settings → Connection pooling*. Ele precisa ser **≥ 13** (com 2 workers × 4 threads, mais o worker e o console). Se for menor, use `GUNICORN_THREADS=3`.
5. Pegue a URL do **Session pooler**: *Connect → Session pooler* (porta **5432**). Monte assim:

   ```
   postgres://postgres.<ref-novo>:<senha-codificada>@aws-0-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require
   ```

   Caracteres especiais da senha precisam ser codificados (`@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`). O host exato (`aws-0-...` ou `aws-1-...`) é o que o painel mostrar.

## 2. Parar o uso do app

No Easypanel, pare os dois serviços (botão **Stop**), nesta ordem:

1. **worker** (para não rodar tarefas nem atualizar o agendamento);
2. **API** (a partir daqui, o app mostra "sem conexão" e ninguém grava no banco antigo).

Não precisa parar o frontend.

## 3. Copiar o banco (no WSL)

Na raiz do repositório, informe as duas URLs sem que elas apareçam na tela nem no histórico:

```bash
read -s -p "URL do banco ANTIGO: " ORIGEM_DATABASE_URL; echo; export ORIGEM_DATABASE_URL
read -s -p "URL do banco NOVO: " DESTINO_DATABASE_URL; echo; export DESTINO_DATABASE_URL
scripts/migrar_banco.sh
```

O esperado:

- **Pré-checagens:** a região e a versão de cada lado (`ORIGEM` nos EUA, `DESTINO` em `sa-east-1`) e "Destino vazio."
- **Dump e restauração:** o tamanho do dump e depois "Restaurado."
- **Ajustes:** o número de sequences ajustadas e "Permissões de anon/authenticated revogadas no public."
- **Conferência:**
  - "RLS ativo em todas as tabelas do public.";
  - "anon e authenticated sem SELECT em nenhuma tabela do public (e sem default privileges).";
  - uma tabela `tabela | origem | destino | ok`, seguida de "Contagens iguais em N tabelas".
- **Fim:** "Tudo certo".

Se der erro, veja [Se der errado](#se-der-errado). **Não troque a `DATABASE_URL` se o script não terminar com "Tudo certo".**

### Por que o script revoga `anon` e `authenticated`

No Supabase, os *default privileges* do papel `postgres` no `public` concedem tudo nas tabelas novas aos papéis da Data API (`anon` e `authenticated`). Essa é uma defesa a mais, além do RLS sem policies e da Data API desligada. No destino, o script:

- revoga desses papéis tudo nas tabelas, sequences e funções do `public`;
- muda os default privileges do papel que conecta (`postgres`) no `public` para não concederem mais nada a eles. Assim, as tabelas criadas por migrations futuras também nascem sem acesso para esses papéis;
- falha se `anon` ou `authenticated` ainda tiverem SELECT em alguma tabela.

Os default privileges de outros papéis internos do Supabase (ex.: `supabase_admin`) não são alterados. Eles não criam tabelas no nosso `public`.

## 4. Apontar a API e o worker para o banco novo

No Easypanel:

1. **API** → *Environment*: troque a `DATABASE_URL` pela URL nova (a mesma do passo 3). Confira também `GUNICORN_WORKERS=2` e `GUNICORN_THREADS=4`. Salve e clique em **Deploy**. Espere o deploy terminar.
   - O entrypoint roda `migrate` e `createcachetable`. Os dois não fazem nada, porque o banco já está completo.
2. Confira a API antes de seguir: `https://<seu-app>/api/health/` deve responder `"status": "ok", "banco": "ok"`.
3. **worker** → *Environment*: troque a `DATABASE_URL` pela mesma URL nova. Salve e clique em **Deploy**. O worker é sempre atualizado depois da API.

## 5. Validar

1. **Health:** `https://<seu-app>/api/health/` responde `{"status": "ok", "banco": "ok", ...}`.
2. **No console da API** (Easypanel → API → *Console*):

   ```bash
   python manage.py verificar_rls
   python manage.py diagnosticar_latencia
   ```

   - `verificar_rls` deve terminar com "Todas as tabelas do public têm RLS."
   - No `diagnosticar_latencia`:
     - *Região do banco* deve ser `sa-east-1`;
     - o mínimo do `SELECT 1` deve cair para poucos ms (antes, era a ida e volta até os EUA);
     - deve aparecer "Reaproveitada";
     - o resumo deve levar bem menos tempo.
3. **No app (iPhone):** abra o app (se pedir, faça login) e confira:
   - saldo, transações do mês, contas do mês e dashboard iguais aos de antes;
   - lance uma transação de teste e apague-a.
4. **Worker:** no admin (`/admin/` → *Django Q* → *Scheduled tasks*), devem existir os dois agendamentos (`pluggy-sincronizacao-diaria` e `financas-preparo-diario`), com a próxima execução no futuro. Nos logs do worker no Easypanel, não deve haver erro de conexão.

## 6. Limpeza

- No terminal do WSL, quando terminar:

  ```bash
  unset ORIGEM_DATABASE_URL DESTINO_DATABASE_URL
  ```

- **Mantenha o projeto antigo por 7 dias** e não apague antes disso. É ele que permite voltar atrás. Projetos inativos do plano gratuito podem ser pausados; se isso acontecer, dá para reativar pelo painel.
- Depois de 7 dias sem problemas, apague o projeto antigo no Supabase (*Project Settings → General → Delete project*).

## Se der errado

**O script falhou antes de "Restaurado":** nada foi gravado no destino (ele diz "Nada foi gravado no destino."). Corrija o problema e rode de novo:

- conexão: a URL, a senha codificada ou o `sslmode`;
- Docker parado;
- destino não vazio.

**O script falhou depois de "Restaurado"** (em sequences, permissões, RLS ou contagens): o destino ficou com os dados, mas a conferência não passou. **Não troque a `DATABASE_URL`.**

- Contagem divergente quase sempre significa que algo gravou na origem durante a cópia (a API ou o worker não estavam parados).
- Para refazer, o mais simples é **apagar o projeto novo e criar outro** (ele está vazio de qualquer outra coisa) e repetir os passos 1 e 3.

**Algo deu errado depois da troca:** volte para o banco antigo, que não foi alterado.

1. Easypanel → **API** → *Environment*: recoloque a `DATABASE_URL` antiga → **Deploy** → confira o `/api/health/`.
2. Easypanel → **worker** → *Environment*: recoloque a `DATABASE_URL` antiga → **Deploy**.

⚠️ O que for lançado no banco novo depois da troca não existe no antigo. Se você voltar atrás depois de usar o app, relance esses itens à mão.

## Teste local do script

Para conferir o script sem tocar em nada de produção (precisa do Docker e do `uv sync`):

```bash
scripts/testar_migracao_local.sh
```

Ele sobe dois Postgres 17 temporários e simula o Supabase (papéis `anon`/`authenticated` e os default privileges que concedem a eles). A origem é preparada com `migrate` e dados de exemplo criados pelos serviços do app. Os casos testados:

1. **Destino vazio:** a cópia passa, as contagens batem, o RLS está ativo, `anon`/`authenticated` ficam sem SELECT, as tabelas novas não voltam a conceder a eles, o `verificar_rls` passa, o login funciona e as sequences aceitam INSERT.
2. **Destino já preenchido:** o script aborta sem mexer no destino.
3. **Saída:** nenhuma URL, senha ou host aparece, nem com a senha errada ou sem a variável, e o diretório temporário não sobra.
