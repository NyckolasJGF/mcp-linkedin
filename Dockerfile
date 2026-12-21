# Imagem do mcp-linkedin em modo LOCAL (stdio), para rodar sem instalar Node no PC.
#
# Construir:  docker build -t mcp-linkedin .
# Rodar:      docker run -i --rm --env-file .env mcp-linkedin
#
# O "-i" é obrigatório: no modo stdio o Claude conversa com o servidor pelo terminal.
# Os segredos (LINKEDIN_ACCESS_TOKEN) entram na hora de rodar, nunca dentro da imagem.

# Etapa 1: instala só as dependências de produção (o tsx roda o TypeScript direto, sem build).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Etapa 2: imagem final, pequena e sem o cache do npm.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src

# Pasta para montar imagens do PC: -v "C:\minhas\imagens:/imagens:ro" e use caminho "/imagens/foto.png".
RUN mkdir /imagens && chown node:node /imagens
# Não roda como root.
USER node

CMD ["node", "node_modules/tsx/dist/cli.mjs", "src/index.ts"]
