// Modo LOCAL: o Claude Desktop liga este programa no seu PC e conversa com ele pelo terminal (stdio).
// Para o modo remoto (Vercel), veja api/index.ts.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { createServer, PASTA_PROJETO } from './servidor.js';

// Lê o .env da pasta do projeto, não importa de onde o servidor foi iniciado
// (o Claude Desktop inicia o servidor a partir de outra pasta).
const ARQUIVO_ENV = resolve(PASTA_PROJETO, '.env');
if (existsSync(ARQUIVO_ENV)) process.loadEnvFile(ARQUIVO_ENV);

void serveStdio(() => createServer('local'));
console.error(`Servidor mcp-linkedin rodando via stdio${process.env.LINKEDIN_ACCESS_TOKEN ? '' : ' (atenção: LINKEDIN_ACCESS_TOKEN não definido)'}`);
