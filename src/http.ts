// Modo REMOTO: o MCP falando HTTP, com a trava de login na frente.
// Uma única função recebe todos os endereços e decide o que fazer pelo caminho da URL:
//
//   /mcp                                       → o MCP em si (exige token)
//   /.well-known/oauth-protected-resource[/mcp] → "para entrar, fale com este servidor de login"
//   /.well-known/oauth-authorization-server    → os endereços do login
//   /register, /authorize, /token              → o login (veja oauth.ts)
//   /                                          → página simples dizendo que está no ar

import { bearerAuthChallengeResponse, createMcpHandler, getOAuthProtectedResourceMetadataUrl, oauthMetadataResponse, verifyBearerToken } from '@modelcontextprotocol/server';

import { autorizar, ESCOPO, metadadosOAuth, preflight, registrar, senhaConfigurada, token, verificador } from './oauth.js';
import { createServer } from './servidor.js';

const mcp = createMcpHandler(() => createServer('remoto'), {
    onerror: e => console.error('Erro no MCP:', e.message)
});

function texto(t: string, status = 200): Response {
    return new Response(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

export async function atender(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const origem = url.origin;
    const recurso = new URL('/mcp', origem);
    const caminho = url.pathname.replace(/\/+$/, '') || '/';

    if (!senhaConfigurada()) {
        return texto(
            'Servidor sem trava: falta a variável MCP_SENHA (com pelo menos 16 caracteres). ' +
                'Adicione em Settings → Environment Variables na Vercel e faça um novo deploy.',
            503
        );
    }

    if (request.method === 'OPTIONS' && caminho !== '/mcp') return preflight();

    const metadados = oauthMetadataResponse(request, {
        oauthMetadata: metadadosOAuth(origem),
        resourceServerUrl: recurso,
        scopesSupported: [ESCOPO],
        resourceName: 'mcp-linkedin',
        dangerouslyAllowInsecureIssuerUrl: url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    });
    if (metadados) return metadados;

    switch (caminho) {
        case '/mcp': {
            const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(recurso);
            let authInfo;
            try {
                authInfo = await verifyBearerToken(request.headers.get('authorization'), {
                    verifier: verificador,
                    requiredScopes: [ESCOPO],
                    resourceMetadataUrl,
                    expectedResource: recurso
                });
            } catch (e) {
                // Sem token (ou token vencido): responde 401 dizendo onde fazer login.
                return bearerAuthChallengeResponse(e, { requiredScopes: [ESCOPO], resourceMetadataUrl });
            }
            return mcp.fetch(request, { authInfo });
        }
        case '/register':
            return request.method === 'POST' ? registrar(request) : texto('Use POST.', 405);
        case '/authorize':
            return autorizar(request, recurso.toString());
        case '/token':
            return request.method === 'POST' ? token(request) : texto('Use POST.', 405);
        case '/':
            return texto(`mcp-linkedin está no ar.\nEndereço para o conector do claude.ai: ${recurso}`);
        default:
            return texto('Não encontrado.', 404);
    }
}
