// Roda o modo remoto no seu PC, para testar antes do deploy: npm run dev:http
// Depois abra http://localhost:3000 ou conecte o MCP Inspector em http://localhost:3000/mcp

import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';

import { atender } from './http.js';
import { PASTA_PROJETO } from './servidor.js';

const ARQUIVO_ENV = resolve(PASTA_PROJETO, '.env');
if (existsSync(ARQUIVO_ENV)) process.loadEnvFile(ARQUIVO_ENV);

const PORTA = Number(process.env.PORT ?? 3000);

createServer(async (req, res) => {
    try {
        const url = `http://${req.headers.host ?? `localhost:${PORTA}`}${req.url}`;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const temCorpo = req.method !== 'GET' && req.method !== 'HEAD';
        const request = new Request(url, {
            method: req.method,
            headers,
            body: temCorpo ? (Readable.toWeb(req) as ReadableStream) : undefined,
            duplex: 'half'
        } as RequestInit);
        const resposta = await atender(request);
        res.writeHead(resposta.status, Object.fromEntries(resposta.headers));
        if (resposta.body) Readable.fromWeb(resposta.body as import('node:stream/web').ReadableStream).pipe(res);
        else res.end();
    } catch (e) {
        console.error(e);
        res.writeHead(500).end('Erro interno');
    }
}).listen(PORTA, () => console.error(`mcp-linkedin (modo remoto) em http://localhost:${PORTA}/mcp`));
