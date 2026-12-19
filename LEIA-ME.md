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
