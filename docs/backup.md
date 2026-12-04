# Backup diário do banco

Todo dia às 3h (horário de São Paulo), o worker faz o backup do schema `public` do banco, criptografa e envia para um bucket compatível com S3 (Cloudflare R2; serve também Backblaze B2 ou AWS S3).

**Como funciona:**

1. **Dump:** `pg_dump` 17 do `public` (sem owner e sem privilégios), comprimido com gzip.
2. **Criptografia:** o dump passa direto do `pg_dump` para o **age**, com a sua **chave pública**. O dump em texto puro nunca toca o disco, e o app confere o cabeçalho do age antes de enviar: arquivo sem criptografia não sobe.
3. **Contagens:** junto vai um segundo arquivo (também criptografado) com as linhas de cada tabela. Ele é tirado do mesmo instante do dump, por um snapshot do Postgres, e a restauração confere os dados com ele.
4. **Nomes:** `diario/financeiro-2026-12-01T060000Z.sql.gz.age` e `...contagens.json.age`, com a data e a hora em UTC (03:00 em São Paulo = 06:00Z).
5. **Retenção:** ficam os **30 backups mais recentes** e o **primeiro de cada mês dos últimos 12 meses**. O resto é apagado depois de cada backup. Outros arquivos do bucket nunca são tocados.
6. **Registro e alerta:** cada execução fica registrada (admin → *Execuções de backup*). Se passar de **36 h sem backup com sucesso**, o Início avisa, **só para superusuário**.
7. **Sem as variáveis `BACKUP_*`,** o backup fica desligado: o worker registra "Backup desligado" no log e o resto do app funciona normalmente.

**Por que um par de chaves:** o servidor só tem a chave **pública**, que serve para criptografar e não para abrir. Quem invadir a VPS, o Easypanel ou o bucket não consegue ler os backups. A chave **privada** fica só com você. **Sem ela, o backup não serve para nada**, então guarde-a como manda o passo 2.

---

## O que fazer, em ordem

### 1. Criar o bucket e o token no Cloudflare R2

1. Entre no painel da Cloudflare e abra **R2 Object Storage**. Se for a primeira vez, ative o R2. O plano gratuito cobre 10 GB, e o backup deste app ocupa poucos MB, mas a Cloudflare pede um cartão para ativar.
2. Clique em **Create bucket**:
   - **Name:** `financeiro-backups`;
   - **Location:** *Automatic*;
   - **Default storage class:** *Standard*.

   Crie o bucket e **não** ative o acesso público (*Public access* fica desligado).
3. Volte para a página do R2 e abra **API → Manage API tokens** (em algumas versões do painel, **Manage R2 API Tokens**). Clique em **Create API token** (o *User API token* serve):
   - **Token name:** `financeiro-backup-worker`;
   - **Permissions:** **Object Read & Write**. Precisa poder apagar, por causa da retenção; o *Admin* não é necessário;
   - **Specify bucket(s):** *Apply to specific buckets only* → `financeiro-backups`;
   - **TTL:** *Forever*. Se preferir que expire, anote a data para trocar antes.
4. Clique em **Create API Token**. A tela mostra **uma vez só**:
   - **Access Key ID** → vai em `BACKUP_S3_ACCESS_KEY_ID`;
   - **Secret Access Key** → vai em `BACKUP_S3_SECRET_ACCESS_KEY`;
   - o endpoint **S3**, `https://<ID da conta>.r2.cloudflarestorage.com` → vai em `BACKUP_S3_ENDPOINT`, **sem** o nome do bucket no fim.

   Copie os três para o gerenciador de senhas antes de fechar a tela.

### 2. Gerar o par de chaves do age (no WSL)

```bash
sudo apt update && sudo apt install -y age
mkdir -p ~/.config/financeiro && chmod 700 ~/.config/financeiro
age-keygen -o ~/.config/financeiro/backup-age.key
chmod 600 ~/.config/financeiro/backup-age.key
age-keygen -y ~/.config/financeiro/backup-age.key   # mostra a chave PÚBLICA (age1...)
```

- A linha `age1...` é a **chave pública**. Ela vai no Easypanel (`BACKUP_CHAVE_CRIPTOGRAFIA`) e não é segredo.
- O arquivo `backup-age.key` tem a **chave privada** (`AGE-SECRET-KEY-1...`). **Ela nunca vai para o Easypanel, o GitHub, o chat ou o servidor.** Se colocar a privada por engano na variável, o app recusa ("tem a chave PRIVADA") sem mostrá-la. Nesse caso, gere um par novo, porque essa já foi exposta.

### 3. Guardar a chave privada (duas cópias, longe do servidor)

1. **Gerenciador de senhas** (1Password, Bitwarden...): crie uma nota segura "Financeiro: chave privada do backup (age)" e cole o conteúdo **inteiro** do arquivo, incluindo as linhas de comentário. Para ver o conteúdo: `cat ~/.config/financeiro/backup-age.key`.
2. **Uma cópia offline:** um pen drive guardado em casa, ou o arquivo impresso. A chave é uma linha curta, então dá para digitar de volta. O papel e o pen drive valem tanto quanto um backup: guarde em lugar seguro.
3. **Confira que a cópia funciona** antes de confiar nela:

   ```bash
   echo "teste" | age -r "$(age-keygen -y ~/.config/financeiro/backup-age.key)" > /tmp/teste.age
   # Recupere a chave da cópia (ex.: cole a nota num arquivo novo) e abra o teste com ELA:
   age -d -i /caminho/da/copia.key /tmp/teste.age   # deve mostrar "teste"
   rm -f /tmp/teste.age
   ```

4. O arquivo `~/.config/financeiro/backup-age.key` no WSL pode ficar (com `chmod 600`) para os testes de restauração. Ele **não** é a única cópia.

> Perdeu a chave privada? Os backups feitos com ela ficam ilegíveis para sempre. Gere um par novo, troque a `BACKUP_CHAVE_CRIPTOGRAFIA` e faça um backup na hora (passo 5).

### 4. Variáveis no Easypanel

No serviço do **worker**, em *Environment*, adicione as 6 variáveis abaixo e salve. Faça isso **antes do merge**: o deploy do merge atualiza o worker já com elas. Se fizer depois, clique em **Deploy** no worker.

| Variável | Valor |
|---|---|
| `BACKUP_S3_ENDPOINT` | `https://<ID da conta>.r2.cloudflarestorage.com` |
| `BACKUP_S3_BUCKET` | `financeiro-backups` |
| `BACKUP_S3_ACCESS_KEY_ID` | o Access Key ID do passo 1 |
| `BACKUP_S3_SECRET_ACCESS_KEY` | o Secret Access Key do passo 1 |
| `BACKUP_S3_REGION` | `auto` |
| `BACKUP_CHAVE_CRIPTOGRAFIA` | a chave **pública** `age1...` do passo 2 |

No serviço da **API**, essas variáveis são **opcionais**:

- o alerta do Início lê o registro das execuções no banco, então a API não precisa delas;
- coloque as mesmas 6 só se quiser rodar `fazer_backup`/`listar_backups` no Console da API. Senão, use o Console do worker.

O worker já usa a imagem nova com `pg_dump` 17 e `age` (vem do `Dockerfile`). O agendamento das 3h é criado pela migration `backup.0002`, que roda no deploy da API.

### 5. Primeiro backup, na hora

No Easypanel, abra o **Console** do serviço do **worker** e rode:

```bash
python manage.py fazer_backup
python manage.py listar_backups
```

O esperado:

- `Backup enviado: diario/financeiro-...sql.gz.age (0.0x MB). Backups antigos apagados pela retenção: 0.`;
- a lista mostra 1 backup, marcado como `(mensal)`, e "Última execução: ... (ok)".

No painel do R2, o bucket deve ter os dois arquivos `.age`.

Se aparecer "Backup desligado: faltam as variáveis ...", confira os nomes no passo 4 e faça o redeploy do worker.

### 6. Primeiro teste de restauração (no WSL, num banco descartável)

Isto prova que o backup abre com a sua chave e que os dados voltam inteiros, sem tocar no banco de produção. Faça o teste agora e **repita a cada 3 meses**.

```bash
git checkout main && git pull        # o script e a imagem vêm do repositório
docker network create restauracao-teste
docker run -d --name restauracao-banco --network restauracao-teste \
  -e POSTGRES_PASSWORD=descartavel postgres:17
until docker exec restauracao-banco pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 1; done

export RESTAURAR_DOCKER_NETWORK=restauracao-teste
export DESTINO_DATABASE_URL='postgres://postgres:descartavel@restauracao-banco:5432/postgres?sslmode=disable'
scripts/restaurar_backup.sh
```

O script pergunta:

- o **endpoint**, o **bucket** e a **região**, com os mesmos valores do passo 4;
- o **Access Key ID** e o **Secret Access Key**, que não aparecem na tela;
- o arquivo da chave privada (Enter aceita `~/.config/financeiro/backup-age.key`);
- **qual backup** restaurar (Enter = o mais recente).

Na primeira vez, ele também constrói a imagem do repositório, o que leva uns minutos.

O esperado, na ordem:

1. "Destino vazio.";
2. a lista de backups;
3. "Chave certa e arquivo íntegro." e "Restaurado.";
4. "RLS ativo em todas as tabelas", "anon e authenticated sem SELECT";
5. a tabela de contagens com tudo `ok` e "Contagens iguais às do backup em N tabelas";
6. "Tudo certo".

Para conferir os dados com os próprios olhos (opcional):

```bash
docker exec -it restauracao-banco psql -U postgres -c \
  "select count(*) as transacoes, max(data) as ultima from financas_transacao;"
```

No fim, apague o banco descartável:

```bash
docker rm -f restauracao-banco && docker network rm restauracao-teste
unset DESTINO_DATABASE_URL RESTAURAR_DOCKER_NETWORK
```

---

## Restauração de verdade (se perder o banco)

1. No Supabase, crie um projeto **novo e vazio** em **sa-east-1**, desligue a **Data API** e pegue a URL do **Session pooler**. Siga os passos 1 a 5 do `docs/migracao-banco-sp.md`.
2. No Easypanel, pare o **worker** e a **API**.
3. No WSL:

   ```bash
   read -s -p "URL do banco NOVO: " DESTINO_DATABASE_URL; echo; export DESTINO_DATABASE_URL
   scripts/restaurar_backup.sh
   ```

4. Com "Tudo certo", troque a `DATABASE_URL` da **API** e do **worker** pela nova (como no passo 4 do `docs/migracao-banco-sp.md`). Suba a API e depois o worker.
5. No Console da API, rode `python manage.py verificar_rls` e `python manage.py migrate --check`. Depois, abra o app e confira o saldo e as últimas transações.

**O que volta:** tudo o que estava no `public` no momento do backup (usuários, transações, contas, recorrências, orçamentos, regras, o agendamento e o histórico de migrations). Lançamentos feitos depois do último backup precisam ser refeitos. Faça logout e login de novo no app, porque os tokens emitidos depois do backup não existem no banco restaurado.

## Se der errado

- **"Backup desligado: faltam as variáveis ...":** falta alguma `BACKUP_*` no worker (passo 4).
- **"tem a chave PRIVADA":** a `BACKUP_CHAVE_CRIPTOGRAFIA` recebeu a privada. Gere um par novo (passo 2) e guarde a nova privada (passo 3).
- **Falha de acesso no envio** (aparece como `ClientError` no registro): confira a Access Key, o Secret, o bucket e se o token tem *Object Read & Write* nesse bucket.
- **Alerta "último backup há N h":** veja o motivo em admin → *Execuções de backup* (campo *erro*, sem segredos) e no log do worker. Rode `python manage.py fazer_backup` no Console do worker para testar na hora.
- **Restauração parou antes de "Restaurado." (chave errada, arquivo corrompido, sem conexão):** nada foi gravado no destino. O script avisa "Nada foi gravado no destino.".
- **Restauração parou na conferência:** os dados estão no destino, mas algo não bateu (ex.: contagem diferente). Não aponte o app para esse banco. Apague o projeto, crie outro vazio e tente com o backup anterior.

## Comandos

| Comando | O que faz |
|---|---|
| `python manage.py fazer_backup` (`make backup`) | Faz o backup agora (registra como "manual") |
| `python manage.py listar_backups` | Lista os backups do bucket (data, tamanho, mensal) e a última execução |
| `scripts/restaurar_backup.sh` | Restaura um backup num Postgres vazio, com conferência |
| `scripts/testar_backup_local.sh` (`make testar-backup`) | Teste de ponta a ponta em Docker: Postgres + S3 de teste (s3mock), backup, restauração e casos de erro. Roda no CI (job `backup-e2e`) |
| `python manage.py agendar_sincronizacao` | Recria os agendamentos diários, incluindo o do backup (3h) |
