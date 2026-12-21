# mcp-linkedin

Servidor MCP que publica posts no **seu perfil pessoal** do LinkedIn, com texto e imagens opcionais.
O Claude escreve o post, você revisa a prévia, e só depois de você aprovar ele publica.

O servidor funciona de dois jeitos, com as mesmas 3 tools:

- **Remoto, na Vercel** (recomendado): o servidor fica na internet e você usa pelo claude.ai, no navegador, no app do celular ou no Claude Desktop. Imagens vão por link (`url`).
- **Local**: o Claude Desktop liga o servidor no seu PC. Imagens podem ser arquivos do PC (`caminho`) ou links (`url`).

## Sumário

- [Como usar no dia a dia](#como-usar-no-dia-a-dia)
- [As 3 tools](#as-3-tools)
- [Antes de começar](#antes-de-começar)
- [Modo remoto (Vercel + claude.ai)](#modo-remoto-vercel--claudeai)
- [Modo local (Claude Desktop)](#modo-local-claude-desktop)
- [Modo local com Docker](#modo-local-com-docker)
- [Manutenção](#manutenção)
- [Problemas comuns](#problemas-comuns)
- [Para quem for mexer no código](#para-quem-for-mexer-no-código)
- [CI (GitHub Actions)](#ci-github-actions)

## Como usar no dia a dia

Com o conector já ligado, é só conversar com o Claude:

1. Peça o post: *"Escreva um post sobre o projeto X com a imagem https://exemplo.com/print.png e me mostre a prévia."*
2. O Claude chama `preparar_post` e mostra a **prévia**: o texto exato, as imagens e a visibilidade. Nada foi publicado ainda.
3. Peça os ajustes que quiser. Cada mudança gera uma prévia nova.
4. Quando estiver bom, diga *"pode publicar"*. O Claude chama `publicar_post`, e o claude.ai ainda pede sua permissão antes de rodar a tool.
5. A resposta traz o link do post publicado.

Para postar só para suas conexões, peça *"visibilidade só para conexões"*. O padrão é público.

## As 3 tools

| Tool | O que faz | Publica? |
|---|---|---|
| `quem_sou_eu` | Mostra de quem é o token (nome, e-mail, id de autor). Serve para testar a conexão. | Não |
| `preparar_post` | Confere o texto e as imagens e devolve uma **prévia** com um **código de confirmação**. | Não |
| `publicar_post` | Publica de verdade. Só aceita se receber o mesmo conteúdo da prévia **e** o código certo. | **Sim** |

O código de confirmação é calculado a partir do texto, das imagens e da visibilidade. Se qualquer coisa mudar depois da prévia, o código não bate e nada é publicado.

**Limites:**

| O quê | Limite |
|---|---|
| Texto | até 3.000 caracteres |
| Imagens por post | até 20 (1 imagem vira post com imagem; 2 ou mais viram post com várias imagens) |
| Formato das imagens | JPG, PNG ou GIF, conferido pelo conteúdo do arquivo, não só pela extensão |
| Tamanho de cada imagem | até 20 MB |
| Chamadas à API do LinkedIn | 150 por dia por usuário (limite do LinkedIn) |

Hashtags (`#exemplo`) continuam clicáveis. Caracteres como `( ) @ [ ]` são tratados automaticamente para o post não sair cortado.

## Antes de começar

Você precisa de:

- **Node.js 20.12 ou mais novo** (só para o modo local ou para testar no PC). Confira com `node -v`.
- Um **app no LinkedIn Developers** com os produtos *Share on LinkedIn* e *Sign In with LinkedIn using OpenID Connect*.
- Um **token de acesso** do LinkedIn com os escopos `openid`, `profile`, `email` e `w_member_social`, gerado no [OAuth 2.0 tools](https://www.linkedin.com/developers/tools/oauth) do LinkedIn. Ele vale 60 dias.

> O token e a senha do conector são segredos. Cole só no `.env` ou no painel da Vercel, nunca num chat, issue ou commit.

## Modo remoto (Vercel + claude.ai)

### Como fica protegido

Como o endereço fica público, o servidor tem uma **trava de login (OAuth)**, que é o jeito que o claude.ai entende:

1. Você adiciona `https://SEU-PROJETO.vercel.app/mcp` como conector no claude.ai.
2. O claude.ai abre uma página do próprio servidor pedindo uma **senha**.
3. Essa senha é a variável `MCP_SENHA`, que só você conhece. Senha certa → o claude.ai recebe um token e passa a usar o MCP.

Sem a senha, ninguém consegue chamar as tools. O acesso do claude.ai se renova sozinho enquanto você usa; se ficar mais de 30 dias sem usar, ele pede a senha de novo.

Se um dia quiser cortar o acesso de todo mundo (inclusive do claude.ai), troque a `MCP_SENHA` na Vercel e faça um novo deploy: todos os tokens antigos deixam de valer na hora.

### Passo 0: criar a senha

No PowerShell, rode isto para gerar uma senha forte (32 caracteres aleatórios):

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

Guarde num gerenciador de senhas. Você vai colar ela **na Vercel** e **na página de login** do servidor, nunca no chat.

### Passo 1: criar a conta na Vercel

1. Entre em [vercel.com/signup](https://vercel.com/signup).
2. Escolha o plano **Hobby** (grátis, para uso pessoal).
3. Clique em **Continue with GitHub** e autorize com a sua conta do GitHub.

### Passo 2: importar o repositório

1. No painel da Vercel, clique em **Add New… → Project**.
2. Em **Import Git Repository**, se o `mcp-linkedin` não aparecer, clique em **Adjust GitHub App Permissions** e libere o acesso a esse repositório.
3. Clique em **Import** ao lado de `mcp-linkedin`.
4. Na tela de configuração:
   - **Framework Preset:** deixe **Other**.
   - **Root Directory:** deixe `./`.
   - **Build and Output Settings:** não mexa (o `vercel.json` já cuida disso).

### Passo 3: variáveis de ambiente (os segredos)

Ainda na tela de configuração, abra **Environment Variables** e adicione:

| Name | Value |
|---|---|
| `LINKEDIN_ACCESS_TOKEN` | o token do LinkedIn |
| `MCP_SENHA` | a senha do Passo 0 (mínimo 16 caracteres) |
| `LINKEDIN_VERSION` | opcional, só se precisar trocar a versão da API |

Depois clique em **Deploy** e espere uns 30 segundos.

> Se você já tinha criado o projeto sem as variáveis: vá em **Settings → Environment Variables**, adicione, e depois em **Deployments** clique nos `...` do último deploy → **Redeploy**. Variável nova só vale depois de um novo deploy.

### Passo 4: conferir se está no ar

Abra `https://SEU-PROJETO.vercel.app` no navegador (o endereço aparece no painel da Vercel, em **Domains**). Deve aparecer:

```
mcp-linkedin está no ar.
Endereço para o conector do claude.ai: https://SEU-PROJETO.vercel.app/mcp
```

Se aparecer "falta a variável MCP_SENHA", volte ao Passo 3.

### Passo 5: adicionar o conector no claude.ai

1. No claude.ai, vá em **Configurações → Conectores** (Settings → Connectors).
2. Clique em **Adicionar conector personalizado** (Add custom connector).
3. **Nome:** `LinkedIn`. **URL:** `https://SEU-PROJETO.vercel.app/mcp` (com o `/mcp` no final). Não precisa preencher nada em "Configurações avançadas".
4. Clique em **Adicionar** e depois em **Conectar**.
5. Abre a página "Liberar acesso ao mcp-linkedin". Digite a `MCP_SENHA` e clique em **Liberar acesso**.
6. Você volta para o claude.ai com o conector ligado. Ele vale também no app do celular e no Claude Desktop.

Teste numa conversa: *"Use quem_sou_eu para ver qual perfil está conectado."*

### Imagens no modo remoto

O servidor na Vercel não enxerga os arquivos do seu PC, então cada imagem vai por **link https público** que abra só a imagem (teste abrindo o link numa aba anônima).

Links de repositório **privado** do GitHub não funcionam, porque precisam de login. Algumas opções que funcionam: um repositório público (link `raw.githubusercontent.com/...`), ou um link direto de imagem de um serviço de hospedagem de imagens.

## Modo local (Claude Desktop)

### 1. Baixar e instalar

No PowerShell, entre na pasta onde quer guardar o projeto e rode:

```powershell
git clone https://github.com/NyckolasJGF/mcp-linkedin.git
cd mcp-linkedin
npm install
```

Se você já tem a pasta, só entre nela e rode `npm install`.

### 2. Colocar o token (você mesmo, nunca no chat)

1. Na pasta `mcp-linkedin`, copie o arquivo de exemplo:
   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```
2. No Bloco de Notas, cole o token logo depois do `=`, sem aspas e sem espaços:
   ```
   LINKEDIN_ACCESS_TOKEN=AQX...seu token...
   ```
3. Salve e feche. O `.gitignore` já impede que o `.env` vá para o Git.

### 3. Testar no Inspector

```powershell
npm run inspector
```

1. O navegador abre o MCP Inspector. Clique em **Connect**.
2. Vá em **Tools** → **List Tools**. Devem aparecer as 3 tools.
3. Clique em `quem_sou_eu` → **Run Tool**. Deve aparecer seu nome e `urn:li:person:...`.
4. Pode testar `preparar_post` à vontade: ele não publica nada.
   Evite rodar `publicar_post` no Inspector, porque ele publica de verdade.

### 4. Conectar ao Claude Desktop

1. Feche o Claude Desktop por completo (inclusive o ícone perto do relógio).
2. No PowerShell, abra o arquivo de configuração:
   ```powershell
   notepad "$env:APPDATA\Claude\claude_desktop_config.json"
   ```
   (Se perguntar se quer criar o arquivo, diga Sim. No Claude Desktop também dá para abrir em
   Configurações → Desenvolvedor → Editar configuração.)
3. Coloque isto, trocando `C:\\CAMINHO\\PARA\\mcp-linkedin` pelo caminho da sua pasta (se já houver outros servidores em `mcpServers`, só adicione o bloco `"linkedin"`):
   ```json
   {
     "mcpServers": {
       "linkedin": {
         "command": "node",
         "args": [
           "C:\\CAMINHO\\PARA\\mcp-linkedin\\node_modules\\tsx\\dist\\cli.mjs",
           "C:\\CAMINHO\\PARA\\mcp-linkedin\\src\\index.ts"
         ]
       }
     }
   }
   ```
   - Para descobrir o caminho, rode `(Get-Location).Path` dentro da pasta do projeto.
   - As barras precisam ser duplas (`\\`).
   - O token **não** vai aqui: o servidor lê o `.env` sozinho.
   - Usamos `node` com o caminho do `tsx` (em vez de `npx`) porque o `npx` costuma falhar no Claude Desktop do Windows.
4. Salve, abra o Claude Desktop de novo e confira em Configurações → Desenvolvedor se "linkedin" aparece como rodando.
5. Numa conversa, experimente: *"Use quem_sou_eu para ver qual perfil está conectado."*
   Depois: *"Escreva um post sobre meu projeto X com a imagem C:\\...\\print.png e me mostre a prévia."*

Se der erro, os registros ficam em `%APPDATA%\Claude\logs\mcp-server-linkedin.log`.

> Se você usa o conector remoto **e** o servidor local no Claude Desktop ao mesmo tempo, vai ver as tools duas vezes. Deixe só um dos dois ligado.

## Modo local com Docker

Dá para rodar o modo local dentro de um container, sem instalar Node no PC. Só precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) e do arquivo `.env` com o token (passo 2 do modo local).

```powershell
docker build -t mcp-linkedin .
docker run -i --rm --env-file .env mcp-linkedin
```

O `-i` é obrigatório: no modo stdio o Claude conversa com o servidor pelo terminal. O token entra só na hora de rodar (`--env-file`), nunca dentro da imagem, e o container não roda como root.

Para o Claude Desktop usar o container, troque o bloco do `mcp-linkedin` no `claude_desktop_config.json` por:

```json
{
  "mcpServers": {
    "mcp-linkedin": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "--env-file", "C:\\caminho\\para\\mcp-linkedin\\.env",
               "-v", "C:\\caminho\\para\\imagens:/imagens:ro", "mcp-linkedin"]
    }
  }
}
```

O `-v` é opcional: ele deixa o container ler uma pasta de imagens do PC. Nesse caso, peça ao Claude para usar o caminho de dentro do container, por exemplo `/imagens/print.png`.

## Manutenção

### Token do LinkedIn venceu (a cada 60 dias)

O sinal é um erro **HTTP 401** ao usar qualquer tool. Para trocar:

1. Gere um token novo no [OAuth 2.0 tools](https://www.linkedin.com/developers/tools/oauth) do LinkedIn, com os mesmos escopos.
2. **Remoto:** na Vercel, abra o projeto → **Settings → Environment Variables**, edite `LINKEDIN_ACCESS_TOKEN`, salve, e depois **Deployments** → `...` do último deploy → **Redeploy**.
3. **Local:** troque o valor no `.env` e reinicie o Claude Desktop.

Dica: anote na agenda um lembrete uns dias antes de vencer.

### Versão da API do LinkedIn

O padrão é `202611`. O LinkedIn desativa versões depois de cerca de um ano; se aparecer erro de versão, coloque uma mais nova (formato `AAAAMM`) em `LINKEDIN_VERSION` (no `.env` ou na Vercel, com Redeploy).

### Deploy automático

Cada mudança na `main` vira deploy novo sozinha na Vercel, inclusive mudanças só no README (não atrapalha nada). Pull requests ganham um endereço de teste (*preview*), que a Vercel protege com login dela. O conector do claude.ai continua usando o endereço principal.

### Ver erros

- **Remoto:** no painel da Vercel, abra o projeto → **Logs**.
- **Local:** `%APPDATA%\Claude\logs\mcp-server-linkedin.log`.

## Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| HTTP 401 do LinkedIn | Token vencido ou colado errado | Gere outro e troque (veja [Manutenção](#manutenção)) |
| "LINKEDIN_ACCESS_TOKEN não está definido" | `.env` fora da pasta do projeto ou linha errada | Confira se o `.env` está na pasta `mcp-linkedin` e se a linha é `LINKEDIN_ACCESS_TOKEN=...` |
| A página da Vercel diz "falta a variável MCP_SENHA" | Variável não criada, menor que 16 caracteres ou sem Redeploy | Adicione em Settings → Environment Variables e faça Redeploy |
| O claude.ai pede a senha de novo | Mais de 30 dias sem usar, ou a `MCP_SENHA` foi trocada | Digite a senha atual na página de login |
| "Não consegui baixar a imagem" | Link não é público, não é https, ou abre uma página em vez da imagem | Teste o link numa aba anônima; ele deve mostrar só a imagem |
| "não é JPG, PNG nem GIF" | Arquivo em outro formato (WEBP, HEIC...) ou link para uma página | Converta para PNG ou JPG |
| "O código de confirmação não bate" | Algo mudou entre a prévia e a publicação | Peça uma prévia nova e aprove de novo |
| Erro de versão da API | Versão `LINKEDIN_VERSION` desativada | Coloque uma versão mais nova |

## Para quem for mexer no código

### Comandos

| Comando | O que faz |
|---|---|
| `npm install` | instala as dependências |
| `npm start` | roda o modo local (stdio) |
| `npm run inspector` | abre o MCP Inspector com o modo local |
| `npm run dev:http` | roda o modo remoto no PC, em `http://localhost:3000` (precisa de `MCP_SENHA` no `.env`) |
| `npm run typecheck` | confere os tipos do TypeScript |
| `npm run smoke` | liga o servidor e confere se as 3 tools aparecem (não chama o LinkedIn) |

### Testar o modo remoto no PC

Com `MCP_SENHA` no seu `.env`, rode `npm run dev:http` e abra `http://localhost:3000`. Para testar as tools, rode `npx @modelcontextprotocol/inspector`, escolha **Streamable HTTP**, URL `http://localhost:3000/mcp`, e clique em **Connect**: ele abre a página de senha.

### Onde está cada coisa

| Arquivo | O que faz |
|---|---|
| `src/servidor.ts` | as 3 tools (iguais nos dois modos) |
| `src/linkedin.ts` | conversa com a API do LinkedIn |
| `src/index.ts` | modo local (stdio, Claude Desktop) |
| `src/http.ts` | modo remoto: recebe os pedidos HTTP e põe a trava na frente do `/mcp` |
| `src/oauth.ts` | a trava: página de senha e tokens assinados (sem banco de dados) |
| `src/http-local.ts` | roda o modo remoto no PC, para testes |
| `api/index.ts` | porta de entrada na Vercel |
| `vercel.json` | manda todos os endereços para `api/index.ts` |
| `public/` | arquivos estáticos (landing page e `robots.txt`) |
| `Dockerfile` | imagem do modo local (stdio) |
| `.github/workflows/ci.yml` | CI: typecheck, smoke test e build do Docker |
| `scripts/smoke-test.mjs` | teste rápido do servidor |

Detalhe importante: no modo local o servidor só escreve em `console.error`, porque no MCP via stdio o `console.log` quebra a comunicação.

### CI (GitHub Actions)

A cada pull request e a cada push na `main`, o GitHub Actions roda `.github/workflows/ci.yml`:

1. **Typecheck** em Node 22 e 24: `npm ci`, `npm run typecheck` e o smoke test.
2. **Docker**: constrói a imagem e roda o smoke test dentro do container.

Se algo falhar, o PR mostra um X vermelho. Para impedir merge com CI vermelho, ligue em *Settings → Branches → Branch protection rules* a opção *Require status checks to pass* e marque os jobs do CI.
