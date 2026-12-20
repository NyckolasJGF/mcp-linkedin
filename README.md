# mcp-linkedin

Servidor MCP que publica posts no **seu perfil pessoal** do LinkedIn, com texto e imagens opcionais.
O Claude escreve o post, você revisa, e só depois de você aprovar ele publica.

## As 3 tools

| Tool | O que faz | Publica? |
|---|---|---|
| `quem_sou_eu` | Mostra de quem é o token (nome, e-mail, id de autor). Serve para testar. | Não |
| `preparar_post` | Confere texto (até 3.000 caracteres) e imagens (JPG/PNG/GIF, até 20) e devolve uma **prévia** com um **código de confirmação**. | Não |
| `publicar_post` | Publica de verdade. Só aceita se receber o mesmo conteúdo da prévia **e** o código certo. | **Sim** |

O código de confirmação é calculado a partir do texto, das imagens e da visibilidade. Se qualquer coisa mudar depois da prévia, o código não bate e nada é publicado. Além disso, o Claude Desktop pede sua permissão antes de rodar cada tool.

O servidor funciona de dois jeitos, com as mesmas 3 tools:

- **Local** (seções 1 a 4): o Claude Desktop liga o servidor no seu PC. Imagens podem ser arquivos do PC (`caminho`) ou links (`url`).
- **Remoto, na Vercel** (seção 5): o servidor fica na internet e você usa pelo claude.ai, inclusive no celular. Imagens só por link (`url`), porque o servidor não enxerga o seu PC.

## 1. Instalar

Abra o PowerShell e rode:

```powershell
cd "$env:USERPROFILE\OneDrive\Área de Trabalho\MCP Linkedin\mcp-linkedin"
npm install
```

## 2. Colocar o token (você mesmo, nunca no chat)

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

O token vale 60 dias. Quando expirar, gere outro no LinkedIn OAuth 2.0 tools e troque no `.env`.

## 3. Testar no Inspector

```powershell
npm run inspector
```

1. O navegador abre o MCP Inspector. Clique em **Connect**.
2. Vá em **Tools** → **List Tools**. Devem aparecer as 3 tools.
3. Clique em `quem_sou_eu` → **Run Tool**. Deve aparecer seu nome e `urn:li:person:...`.
   - Erro de token não definido: o `.env` não está na pasta certa ou a linha está errada.
   - HTTP 401: token expirado ou colado errado.
4. Pode testar `preparar_post` à vontade: ele não publica nada.
   Evite rodar `publicar_post` no Inspector, porque ele publica de verdade.

## 4. Conectar ao Claude Desktop

1. Feche o Claude Desktop por completo (inclusive o ícone perto do relógio).
2. No PowerShell, abra o arquivo de configuração:
   ```powershell
   notepad "$env:APPDATA\Claude\claude_desktop_config.json"
   ```
   (Se perguntar se quer criar o arquivo, diga Sim. No Claude Desktop também dá para abrir em
   Configurações → Desenvolvedor → Editar configuração.)
3. Coloque isto (se já houver outros servidores em `mcpServers`, só adicione o bloco `"linkedin"`):
   ```json
   {
     "mcpServers": {
       "linkedin": {
         "command": "node",
         "args": [
           "C:\\Users\\andre\\OneDrive\\Área de Trabalho\\MCP Linkedin\\mcp-linkedin\\node_modules\\tsx\\dist\\cli.mjs",
           "C:\\Users\\andre\\OneDrive\\Área de Trabalho\\MCP Linkedin\\mcp-linkedin\\src\\index.ts"
         ]
       }
     }
   }
   ```
   As barras precisam ser duplas (`\\`). O token **não** vai aqui: o servidor lê o `.env` sozinho.
4. Salve, abra o Claude Desktop de novo e confira em Configurações → Desenvolvedor se "linkedin" aparece como rodando.
5. Numa conversa, experimente: *"Use quem_sou_eu para ver qual perfil está conectado."*
   Depois: *"Escreva um post sobre meu projeto X com a imagem C:\\...\\print.png e me mostre a prévia."*

Se der erro, os registros ficam em `%APPDATA%\Claude\logs\mcp-server-linkedin.log`.

## Observações

- Versão da API: o padrão é `202611`. O LinkedIn desativa versões depois de cerca de um ano; se aparecer erro de versão, coloque uma mais nova em `LINKEDIN_VERSION` no `.env`.
- Limite do LinkedIn: 150 chamadas por dia por usuário.
- Hashtags (`#exemplo`) continuam clicáveis. Caracteres como `( ) @ [ ]` são tratados automaticamente para o post não sair cortado.
- O servidor só escreve em `console.error`, porque no MCP via stdio o `console.log` quebra a comunicação.

## 5. Modo remoto (deploy na Vercel)

### Como fica protegido

Como o endereço fica público, o servidor tem uma **trava de login (OAuth)**, que é o jeito que o claude.ai entende:

1. Você adiciona `https://SEU-PROJETO.vercel.app/mcp` como conector no claude.ai.
2. O claude.ai abre uma página do próprio servidor pedindo uma **senha**.
3. Essa senha é a variável `MCP_SENHA`, que só você conhece. Senha certa → o claude.ai recebe um token e passa a usar o MCP.

Sem a senha, ninguém consegue chamar as tools. Se um dia quiser cortar o acesso de todo mundo (inclusive do claude.ai), troque a `MCP_SENHA` na Vercel e faça um novo deploy: todos os tokens antigos deixam de valer na hora.

### Passo 0: criar a senha

No PowerShell, rode isto para gerar uma senha forte (32 caracteres aleatórios):

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

Guarde num gerenciador de senhas. Você vai colar ela **na Vercel** e **na página de login** do servidor, nunca no chat.

### Passo 1: criar a conta na Vercel

1. Entre em [vercel.com/signup](https://vercel.com/signup).
2. Escolha o plano **Hobby** (grátis, para uso pessoal).
3. Clique em **Continue with GitHub** e autorize com a sua conta `NyckolasJGF`.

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
| `LINKEDIN_ACCESS_TOKEN` | o token do LinkedIn (o mesmo do seu `.env`) |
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

O servidor na Vercel não enxerga os arquivos do seu PC, então cada imagem vai por **link https público** que abra só a imagem (teste abrindo o link numa aba anônima). Exemplo de pedido:
*"Escreva um post sobre o projeto X com a imagem https://exemplo.com/print.png e me mostre a prévia."*

Links de repositório **privado** do GitHub não funcionam, porque precisam de login.

### Manutenção

- **Token do LinkedIn venceu (a cada 60 dias):** gere outro no OAuth 2.0 tools, troque `LINKEDIN_ACCESS_TOKEN` em **Settings → Environment Variables** e faça **Redeploy**.
- **Erros:** no painel da Vercel, abra o projeto → **Logs**.
- **Deploy automático:** cada mudança na `main` vira deploy novo sozinha. Pull requests ganham um endereço de teste (*preview*), que a Vercel protege com login dela.

### Testar o modo remoto no PC (opcional)

Com `MCP_SENHA` no seu `.env`:

```powershell
npm run dev:http
```

Abra `http://localhost:3000`. Para testar as tools, rode `npx @modelcontextprotocol/inspector`, escolha **Streamable HTTP**, URL `http://localhost:3000/mcp`, e clique em **Connect**: ele abre a página de senha.

### Onde está cada coisa no código

| Arquivo | O que faz |
|---|---|
| `src/servidor.ts` | as 3 tools (iguais nos dois modos) |
| `src/linkedin.ts` | conversa com a API do LinkedIn |
| `src/index.ts` | modo local (stdio, Claude Desktop) |
| `src/http.ts` | modo remoto: recebe os pedidos HTTP e põe a trava na frente do `/mcp` |
| `src/oauth.ts` | a trava: página de senha e tokens assinados |
| `api/index.ts` | porta de entrada na Vercel |
| `vercel.json` | manda todos os endereços para `api/index.ts` |

