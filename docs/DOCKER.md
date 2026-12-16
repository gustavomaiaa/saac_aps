# SAAC com Docker

O SAAC roda em dois containers (frontend e backend) e, opcionalmente, um terceiro com o Ollama. Não é preciso instalar Node nem Python.

```mermaid
flowchart LR
    N["Navegador<br/>http://localhost:8080"]

    subgraph D["Docker Compose · rede saac"]
        F["frontend<br/>nginx sem root :8080<br/>arquivos estáticos + proxy"]
        B["backend<br/>Node 22 sem root :3000<br/>API Express"]
        O["ollama :11434<br/>somente com o profile ia"]
        V[("volume saac-dados<br/>saac.db e demo.db")]
        M[("volume saac-ollama<br/>modelos")]
    end

    H["Ollama do computador<br/>:11434"]

    N -->|"telas e /api"| F
    F -->|"/api"| B
    B --- V
    B -.->|"padrão: host.docker.internal"| H
    B -.->|"profile ia: http://ollama:11434"| O
    O --- M
```

- Só o frontend é publicado para o navegador, em `127.0.0.1:8080`. O backend não tem porta publicada.
- A API é chamada em `/api`, na mesma origem das telas; CORS não entra no caminho.
- A IA continua 100% local: o backend só aceita um Ollama em `localhost`, `127.0.0.1`, `host.docker.internal` ou, dentro do container, `ollama`.

## Qual modo usar

| Modo | Quando | Memória |
|---|---|---|
| **Ollama no computador** (recomendado) | Você já tem, ou pode instalar, o [Ollama para Windows](https://ollama.com/download). É o mais leve e usa a GPU se houver. | Os containers do SAAC usam pouco; o modelo fica fora do Docker. |
| **Ollama em container** (profile `ia`) | Você não quer instalar nada além do Docker. | O modelo de 8B precisa caber na memória do WSL2: veja [Memória do Docker Desktop](#memória-do-docker-desktop). |
| **Sem IA** | Só quer ver o sistema. | Nada a fazer: tudo funciona, e as telas de IA mostram "IA local indisponível". |

## Passo a passo no Windows

1. Instale o [Docker Desktop](https://www.docker.com/products/docker-desktop/), abra e espere aparecer **Engine running**.
2. Baixe o projeto e entre na pasta:

   ```powershell
   git clone https://github.com/gustavomaiaa/saac_aps.git
   cd saac_aps
   ```

3. Suba o sistema. O `-CriarEnv` cria o `.env` com um segredo forte e um código de convite aleatórios (só na primeira vez):

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1 -CriarEnv
   ```

4. Crie os dados de exemplo:

   ```powershell
   docker compose exec backend node seed.js
   ```

5. Abra **http://localhost:8080** e entre com `admin@saac.demo` / `admin123`.

6. Para a IA pelo Ollama do computador (opcional), instale o Ollama e baixe os dois modelos:

   ```powershell
   ollama pull llama3.1:8b
   ollama pull nomic-embed-text
   ```

7. Para parar:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\docker-down.ps1
   ```

### Sem os scripts (Windows, Linux ou macOS)

```bash
cp .env.docker.example .env        # PowerShell: Copy-Item .env.docker.example .env
# edite o .env: preencha JWT_SECRET e CODIGO_CONVITE (o arquivo diz como gerar o segredo)
docker compose up -d --build --wait
docker compose exec backend node seed.js
# http://localhost:8080
docker compose down
```

Sem `JWT_SECRET` ou `CODIGO_CONVITE`, o `docker compose` para antes de criar qualquer coisa e diz qual variável falta.

## Modo demonstração

Usa um banco separado (`demo.db`) no mesmo volume, recriado do zero a cada execução, com órgãos, achados, planos de ação e Auditorias. O `saac.db` não é tocado.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\docker-demo.ps1
```

Os mesmos passos sem o script:

```bash
docker compose stop backend
docker compose run --rm --no-deps -e SAAC_DEMO_DB=/data/demo.db backend node demo.js
docker compose --env-file .env --env-file docker/demo.env up -d --wait
```

Para voltar ao banco normal: `docker compose up -d --wait` (ou `docker-up.ps1`).

## IA com o Ollama em container

O arquivo `docker/ia.env` liga o profile `ia` e aponta o backend para `http://ollama:11434`. Por isso o comando leva os dois `--env-file`; só `--profile ia` subiria o Ollama sem mudar o endereço usado pelo backend.

Se o Ollama do computador estiver aberto, a porta 11434 já está em uso: coloque `OLLAMA_PORTA=11435` no `.env` antes.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1 -IA
docker compose exec backend node seed.js
powershell -ExecutionPolicy Bypass -File scripts\docker-modelos.ps1
```

`docker-modelos.ps1` baixa `llama3.1:8b` e `nomic-embed-text` para o volume `saac-ollama`, gera os embeddings dos achados já cadastrados e confere `/api/ia/status` (faz login com o admin do seed; use `-Email` e `-Senha` para outro usuário).

Sem os scripts:

```bash
docker compose --env-file .env --env-file docker/ia.env up -d --build --wait
docker compose --env-file .env --env-file docker/ia.env exec ollama ollama pull llama3.1:8b
docker compose --env-file .env --env-file docker/ia.env exec ollama ollama pull nomic-embed-text
docker compose --env-file .env --env-file docker/ia.env exec backend node embeddings.js
```

Para voltar ao Ollama do computador: `docker compose up -d --wait` recria o backend com o endereço padrão.

### Memória do Docker Desktop

No Windows, o Docker Desktop roda dentro do WSL2, que por padrão usa só uma parte da RAM. Para o modelo de 8B em container, reserve de **10 a 12 GB**:

1. Crie ou edite `%UserProfile%\.wslconfig`:

   ```ini
   [wsl2]
   memory=12GB
   ```

2. Rode `wsl --shutdown` e abra o Docker Desktop de novo.
3. Confira com `docker info --format "{{.MemTotal}}"`.

Se a máquina não tem essa memória, use o Ollama do computador ou um modelo menor (`OLLAMA_MODEL=llama3.2:3b` no `.env`).

## Números medidos

Medição de 16/12/2026 num notebook com i5-13420H e 15,7 GB de RAM, Windows 11, Docker Desktop 4.91, WSL2 com o limite padrão (7,6 GiB), IA só em CPU. Servem de ordem de grandeza; os tempos de download dependem da internet.

| Imagem | Download | Em disco |
|---|---:|---:|
| `saac-frontend:local` | 26 MB | 91 MB |
| `saac-backend:local` | 81 MB | 334 MB |
| `ollama/ollama:latest` (só no profile `ia`) | 3,46 GB | 8,56 GB |

| Etapa | Tempo |
|---|---:|
| Primeiro build do backend, com download da imagem base | 60 s |
| Primeiro build do frontend, com download da imagem base | 12 s |
| Subir com as imagens prontas, até ficar saudável | 15 a 30 s |
| Baixar a imagem do Ollama (nesta conexão) | 77 min |
| Baixar `llama3.1:8b` (nesta conexão) | 25 min |
| Baixar `nomic-embed-text` (nesta conexão) | 90 s |
| Primeira sugestão de severidade, incluindo carregar o modelo | 221 s |
| Sugestões seguintes, com o modelo carregado | 14 a 17 s |

| Container | Memória em uso | Limite |
|---|---:|---:|
| frontend | 13 MiB | 128 MiB |
| backend | 34 MiB | 512 MiB |
| ollama, com o 8B e os embeddings carregados | 6,2 GiB | os 7,6 GiB do WSL2 |

Com o WSL2 no padrão o 8B coube, mas ocupou cerca de 80% da memória do Docker; por isso a recomendação de 10 a 12 GB.

## Variáveis

Todas ficam no `.env` da raiz; o modelo comentado é o [.env.docker.example](../.env.docker.example).

| Variável | Padrão | Para que serve |
|---|---|---|
| `JWT_SECRET` | obrigatória | Segredo dos tokens de login, com 32 caracteres ou mais |
| `CODIGO_CONVITE` | obrigatória | Código pedido no cadastro de novos usuários |
| `SAAC_PORTA` | `8080` | Porta do sistema no computador |
| `SAAC_BIND` | `127.0.0.1` | Interface de rede. `0.0.0.0` abre para a rede local (troque antes a senha do admin do seed) |
| `OLLAMA_PORTA` | `11434` | Porta do Ollama em container, sempre em `127.0.0.1` |
| `OLLAMA_URL` | `http://host.docker.internal:11434` | Endereço do Ollama visto pelo backend |
| `OLLAMA_MODEL` | `llama3.1:8b` | Modelo de texto |
| `IA_MODO_SEVERIDADE` | `llm` | `llm` ou `hibrido` |
| `OLLAMA_TIMEOUT_MS` | `120000` (`300000` com `docker/ia.env`) | Tempo máximo de uma chamada à IA |
| `OLLAMA_KEEP_ALIVE` | `30m` | Tempo com o modelo carregado após o uso |
| `OLLAMA_NUM_CTX` | `4096` | Janela de contexto do modelo |
| `CORS_ORIGIN` | `http://localhost:8080` | Só importa para clientes em outra origem |
| `LOGIN_MAX_TENTATIVAS` | `5` | Falhas de login por IP + e-mail antes do bloqueio |
| `CADASTRO_LIMITE_POR_HORA` | `10` | Tentativas de cadastro por IP e por hora |
| `IA_LIMITE_POR_MINUTO` | `10` | Chamadas de IA por usuário e por minuto |
| `IA_LIMITE_SEMELHANTES_POR_MINUTO` | `30` | Consultas de achados parecidos por usuário e por minuto |
| `SAAC_MEM_BACKEND` | `512m` | Limite de memória do backend |
| `SAAC_MEM_FRONTEND` | `128m` | Limite de memória do frontend |
| `SAAC_MEM_OLLAMA` | `10g` | Limite de memória do Ollama em container |

## Comandos do dia a dia

| Para | Comando |
|---|---|
| Ver o estado | `docker compose ps` |
| Ver os logs | `docker compose logs -f backend` |
| Conferir a saúde | abrir `http://localhost:8080/api/health` |
| Atualizar depois de um `git pull` | `docker compose up -d --build --wait` |
| Parar, mantendo os dados | `docker compose down` |
| Apagar tudo, inclusive o banco | `docker compose down -v` |
| Testar a instalação inteira | `bash scripts/docker-smoke.sh` |

## Backup e restauração

O banco fica no volume `saac-dados`. Os comandos usam a própria imagem do backend, sem baixar mais nada. Rode na pasta do projeto, no PowerShell.

**Backup** (cria `backups\saac-dados.tgz`):

```powershell
New-Item -ItemType Directory -Force backups
docker compose stop backend
docker compose run --rm --no-deps --user root -v "${PWD}/backups:/backup" backend tar czf /backup/saac-dados.tgz -C /data .
docker compose up -d --wait
```

**Restauração** (substitui o banco atual pelo do arquivo):

```powershell
docker compose stop backend
docker compose run --rm --no-deps --user root -v "${PWD}/backups:/backup" backend sh -c "rm -f /data/*.db* && tar xzf /backup/saac-dados.tgz -C /data && chown -R node:node /data"
docker compose up -d --wait
```

O backend é parado antes para o SQLite não ser copiado no meio de uma gravação.

## Solução de problemas

### Docker Desktop fechado

Mensagem parecida com `failed to connect to the docker API` ou `error during connect`. Abra o Docker Desktop, espere **Engine running** e repita o comando. Se ele não sai de "Starting", rode `wsl --shutdown` e abra de novo.

### Porta ocupada

Mensagem com `port is already allocated`, `ports are not available` ou `bind`. Escolha outra porta no `.env` e suba de novo:

- conflito na 8080: `SAAC_PORTA=8081` e abra `http://localhost:8081`
- conflito na 11434 (em geral o Ollama do computador aberto): `OLLAMA_PORTA=11435`

Para ver quem usa a porta: `Get-NetTCPConnection -LocalPort 8080 -State Listen`.

### O backend não alcança o `host.docker.internal`

As telas de IA dizem "IA local indisponível", mas o Ollama está aberto no computador.

1. O Ollama responde no computador? Abra `http://localhost:11434`; deve aparecer `Ollama is running`.
2. O container o enxerga?

   ```powershell
   docker compose exec backend node -e "fetch('http://host.docker.internal:11434').then(r => r.text()).then(console.log, e => console.log(e.cause))"
   ```

3. Confira se o `.env` não tem `OLLAMA_URL=http://localhost:11434`: dentro do container, `localhost` é o próprio container.
4. No Linux, o Ollama escuta só em `127.0.0.1` por padrão e os containers não chegam nele. Inicie com `OLLAMA_HOST=0.0.0.0` (e proteja a porta no firewall) ou use o profile `ia`.

### Ollama sem resposta

- **Modelo ausente:** a mensagem cita o modelo. Rode `ollama pull llama3.1:8b` e `ollama pull nomic-embed-text` (no modo container, `docker-modelos.ps1`).
- **Tempo esgotado na primeira pergunta:** o modelo ainda estava carregando. Tente de novo ou aumente `OLLAMA_TIMEOUT_MS` no `.env`.
- **Container do Ollama reiniciando ou `signal: killed` nos logs:** falta memória. Veja [Memória do Docker Desktop](#memória-do-docker-desktop) ou use `OLLAMA_MODEL=llama3.2:3b`.
- **Logs:** `docker compose --env-file .env --env-file docker/ia.env logs --tail 50 ollama`.

### Volume corrompido

O backend fica em `Restarting` e `docker compose logs backend` mostra `file is not a database` ou `database disk image is malformed`.

- **Com backup:** siga a [Restauração](#backup-e-restauração).
- **Sem backup:** guarde o arquivo ruim e deixe o sistema criar um banco novo:

  ```powershell
  docker compose stop backend
  docker compose run --rm --no-deps backend sh -c "mv /data/saac.db /data/saac.db.corrompido; rm -f /data/saac.db-wal /data/saac.db-shm"
  docker compose up -d --wait
  docker compose exec backend node seed.js
  ```

### O script .ps1 não roda

`a execução de scripts foi desabilitada neste sistema`: chame com `powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1`, que vale só para essa execução.
