// A "trava" do modo remoto: um servidor de login OAuth 2.1 bem pequeno, feito para UMA pessoa.
//
// Como funciona, em português claro:
//  1. Você adiciona https://SEU-APP.vercel.app/mcp como conector no claude.ai.
//  2. O claude.ai tenta usar o MCP sem login, recebe "401" e descobre onde fica o login.
//  3. Abre uma página deste servidor pedindo a SENHA (a variável MCP_SENHA da Vercel).
//  4. Senha certa → o claude.ai recebe um "token de acesso" assinado e passa a usá-lo em todo pedido.
//
// Não há banco de dados: todos os códigos e tokens são assinados com uma chave derivada da MCP_SENHA
// (HMAC-SHA256). Trocar a MCP_SENHA na Vercel invalida na hora todos os tokens já emitidos.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import type { AuthInfo, OAuthMetadata } from '@modelcontextprotocol/server';
import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';

export const ESCOPO = 'mcp';
const DURACAO_CODIGO = 5 * 60; // 5 minutos
const DURACAO_ACESSO = 60 * 60; // 1 hora
const DURACAO_RENOVACAO = 30 * 24 * 60 * 60; // 30 dias
const TAMANHO_MINIMO_SENHA = 16;

// Para onde o login pode devolver o usuário. Qualquer outro endereço é recusado.
const REDIRECTS_PERMITIDOS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

export function redirectPermitido(uri: string): boolean {
    if (REDIRECTS_PERMITIDOS.includes(uri)) return true;
    // Claude Code e o MCP Inspector usam um endereço local, com porta que muda a cada vez.
    try {
        const u = new URL(uri);
        return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
    } catch {
        return false;
    }
}

// ---------- Senha e assinatura ----------

export function senhaConfigurada(): string | null {
    const s = process.env.MCP_SENHA?.trim();
    return s && s.length >= TAMANHO_MINIMO_SENHA ? s : null;
}

function chave(): Buffer {
    const senha = senhaConfigurada();
    if (!senha) throw new Error('MCP_SENHA não configurada');
    return createHash('sha256').update(`mcp-linkedin/tokens/v1:${senha}`).digest();
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

type Conteudo = { typ: 'code' | 'access' | 'refresh'; exp: number; cid: string; res: string; ru?: string; cc?: string; jti?: string };

function assinar(c: Conteudo): string {
    const corpo = b64(JSON.stringify(c));
    return `${corpo}.${b64(createHmac('sha256', chave()).update(corpo).digest())}`;
}

function conferirAssinatura(token: string, typ: Conteudo['typ']): Conteudo | null {
    const [corpo, assinatura, ...resto] = token.split('.');
    if (!corpo || !assinatura || resto.length) return null;
    const esperada = createHmac('sha256', chave()).update(corpo).digest();
    const recebida = Buffer.from(assinatura, 'base64url');
    if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
    let c: Conteudo;
    try {
        c = JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8'));
    } catch {
        return null;
    }
    if (c.typ !== typ || typeof c.exp !== 'number' || c.exp < agora()) return null;
    return c;
}

const agora = () => Math.floor(Date.now() / 1000);

function senhaCorreta(tentativa: string): boolean {
    const senha = senhaConfigurada();
    if (!senha) return false;
    // Compara os hashes para não vazar nada pelo tempo de resposta.
    const a = createHash('sha256').update(tentativa).digest();
    const b = createHash('sha256').update(senha).digest();
    return timingSafeEqual(a, b);
}

// ---------- Metadados (como o claude.ai descobre o login) ----------

export function metadadosOAuth(origem: string): OAuthMetadata {
    return {
        issuer: origem,
        authorization_endpoint: `${origem}/authorize`,
        token_endpoint: `${origem}/token`,
        registration_endpoint: `${origem}/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: [ESCOPO]
    };
}

/** Confere o token que o claude.ai manda em cada pedido ao /mcp. */
export const verificador = {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
        const c = conferirAssinatura(token, 'access');
        if (!c) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Token inválido ou expirado');
        return { token, clientId: c.cid, scopes: [ESCOPO], expiresAt: c.exp, resource: new URL(c.res) };
    }
};

// ---------- Respostas HTTP ----------

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

function json(dados: unknown, status = 200): Response {
    return new Response(JSON.stringify(dados), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS }
    });
}

const erroOAuth = (error: string, descricao: string, status = 400) => json({ error, error_description: descricao }, status);

async function lerFormulario(request: Request): Promise<URLSearchParams> {
    const tipo = request.headers.get('content-type') ?? '';
    if (tipo.includes('application/json')) {
        const dados = (await request.json().catch(() => ({}))) as Record<string, string>;
        return new URLSearchParams(dados);
    }
    return new URLSearchParams(await request.text());
}

// ---------- /register (Dynamic Client Registration, RFC 7591) ----------

export async function registrar(request: Request): Promise<Response> {
    const dados = (await request.json().catch(() => null)) as { redirect_uris?: unknown; client_name?: unknown } | null;
    const uris = dados?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || !uris.every(u => typeof u === 'string' && redirectPermitido(u))) {
        return erroOAuth('invalid_redirect_uri', 'Endereço de retorno não permitido por este servidor.');
    }
    return json(
        {
            client_id: `cli_${randomBytes(12).toString('hex')}`,
            client_id_issued_at: agora(),
            client_name: typeof dados?.client_name === 'string' ? dados.client_name : undefined,
            redirect_uris: uris,
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
            scope: ESCOPO
        },
        201
    );
}

// ---------- /authorize (a página da senha) ----------

const escapar = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function paginaLogin(campos: Record<string, string>, destino: string, mensagem?: string): Response {
    const ocultos = Object.entries(campos)
        .map(([k, v]) => `<input type="hidden" name="${escapar(k)}" value="${escapar(v)}">`)
        .join('\n      ');
    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Entrar no mcp-linkedin</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f3f2ef; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    main { background: #fff; padding: 2rem; border-radius: 12px; max-width: 380px; width: 90%; box-shadow: 0 2px 12px #0002; }
    h1 { font-size: 1.25rem; margin-top: 0; }
    p { color: #444; line-height: 1.4; }
    input[type=password] { width: 100%; box-sizing: border-box; padding: .7rem; font-size: 1rem; border: 1px solid #aaa; border-radius: 8px; }
    button { margin-top: 1rem; width: 100%; padding: .7rem; font-size: 1rem; background: #0a66c2; color: #fff; border: 0; border-radius: 8px; cursor: pointer; }
    .erro { color: #b00020; font-weight: 600; }
    code { background: #eee; padding: 0 .3rem; border-radius: 4px; }
  </style>
</head>
<body>
  <main>
    <h1>Liberar acesso ao mcp-linkedin</h1>
    <p><code>${escapar(destino)}</code> está pedindo acesso para publicar no seu LinkedIn por este servidor.</p>
    <p>Digite a senha que você colocou na variável <code>MCP_SENHA</code> da Vercel.</p>
    ${mensagem ? `<p class="erro">${escapar(mensagem)}</p>` : ''}
    <form method="post" action="/authorize">
      ${ocultos}
      <input type="password" name="senha" autocomplete="current-password" placeholder="Senha" required autofocus>
      <button type="submit">Liberar acesso</button>
    </form>
  </main>
</body>
</html>`;
    return new Response(html, {
        status: mensagem ? 401 : 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' }
    });
}

function paginaErro(mensagem: string): Response {
    return new Response(`<!DOCTYPE html><meta charset="utf-8"><title>Erro</title><p style="font-family:sans-serif">${escapar(mensagem)}</p>`, {
        status: 400,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
}

export async function autorizar(request: Request, recursoPadrao: string): Promise<Response> {
    const p = request.method === 'POST' ? await lerFormulario(request) : new URL(request.url).searchParams;
    const campos = {
        response_type: p.get('response_type') ?? '',
        client_id: p.get('client_id') ?? '',
        redirect_uri: p.get('redirect_uri') ?? '',
        code_challenge: p.get('code_challenge') ?? '',
        code_challenge_method: p.get('code_challenge_method') ?? '',
        state: p.get('state') ?? '',
        resource: p.get('resource') || recursoPadrao
    };

    // Endereço de retorno estranho: mostra erro e NÃO redireciona (evita mandar o código para um site qualquer).
    if (!redirectPermitido(campos.redirect_uri)) return paginaErro('Endereço de retorno não permitido por este servidor.');
    if (!campos.client_id) return paginaErro('Falta o client_id.');

    const voltar = (params: Record<string, string>) => {
        const destino = new URL(campos.redirect_uri);
        for (const [k, v] of Object.entries(params)) destino.searchParams.set(k, v);
        if (campos.state) destino.searchParams.set('state', campos.state);
        return Response.redirect(destino.toString(), 302);
    };
    if (campos.response_type !== 'code') return voltar({ error: 'unsupported_response_type' });
    if (!campos.code_challenge || campos.code_challenge_method !== 'S256') {
        return voltar({ error: 'invalid_request', error_description: 'PKCE S256 obrigatório' });
    }
    if (campos.resource !== recursoPadrao) return voltar({ error: 'invalid_target', error_description: 'Recurso desconhecido' });

    const destino = new URL(campos.redirect_uri).host;
    if (request.method !== 'POST') return paginaLogin(campos, destino);

    if (!senhaCorreta(p.get('senha') ?? '')) {
        // Um segundo de espera a cada erro deixa a força bruta lenta.
        await new Promise(r => setTimeout(r, 1000));
        return paginaLogin(campos, destino, 'Senha incorreta.');
    }

    const codigo = assinar({
        typ: 'code',
        exp: agora() + DURACAO_CODIGO,
        cid: campos.client_id,
        res: campos.resource,
        ru: campos.redirect_uri,
        cc: campos.code_challenge
    });
    return voltar({ code: codigo });
}

// ---------- /token (troca o código por tokens, e renova) ----------

function emitirTokens(cid: string, res: string): Response {
    const exp = agora();
    return json({
        access_token: assinar({ typ: 'access', exp: exp + DURACAO_ACESSO, cid, res, jti: randomBytes(8).toString('hex') }),
        token_type: 'Bearer',
        expires_in: DURACAO_ACESSO,
        refresh_token: assinar({ typ: 'refresh', exp: exp + DURACAO_RENOVACAO, cid, res, jti: randomBytes(8).toString('hex') }),
        scope: ESCOPO
    });
}

export async function token(request: Request): Promise<Response> {
    const p = await lerFormulario(request);
    const tipo = p.get('grant_type');

    if (tipo === 'authorization_code') {
        const c = conferirAssinatura(p.get('code') ?? '', 'code');
        if (!c) return erroOAuth('invalid_grant', 'Código inválido ou expirado.');
        if (p.get('client_id') && p.get('client_id') !== c.cid) return erroOAuth('invalid_grant', 'client_id diferente.');
        if (p.get('redirect_uri') !== c.ru) return erroOAuth('invalid_grant', 'redirect_uri diferente.');
        const verificadorPkce = p.get('code_verifier') ?? '';
        const desafio = createHash('sha256').update(verificadorPkce).digest('base64url');
        if (!verificadorPkce || desafio !== c.cc) return erroOAuth('invalid_grant', 'PKCE não confere.');
        return emitirTokens(c.cid, c.res);
    }

    if (tipo === 'refresh_token') {
        const c = conferirAssinatura(p.get('refresh_token') ?? '', 'refresh');
        if (!c) return erroOAuth('invalid_grant', 'Token de renovação inválido ou expirado.');
        if (p.get('client_id') && p.get('client_id') !== c.cid) return erroOAuth('invalid_grant', 'client_id diferente.');
        return emitirTokens(c.cid, c.res);
    }

    return erroOAuth('unsupported_grant_type', 'Use authorization_code ou refresh_token.');
}

export function preflight(): Response {
    return new Response(null, { status: 204, headers: CORS });
}
