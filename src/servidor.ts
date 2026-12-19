// As 3 tools do MCP. Este arquivo é o mesmo nos dois modos:
//  - local  (src/index.ts): o Claude Desktop liga o servidor no seu PC, via stdio
//  - remoto (api/index.ts): o servidor fica na Vercel e o claude.ai fala com ele via HTTP

import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

import { buscarPerfil, criarPost, enviarImagem, ErroLinkedIn, type Visibilidade } from './linkedin.js';

export type Modo = 'local' | 'remoto';

export const PASTA_PROJETO = fileURLToPath(new URL('..', import.meta.url));

const LIMITE_CARACTERES = 3000;
const LIMITE_IMAGENS = 20;
const LIMITE_BYTES_IMAGEM = 20 * 1024 * 1024; // 20 MB
const FORMATOS = new Set(['.jpg', '.jpeg', '.png', '.gif']);

type ImagemPedida = { caminho?: string; url?: string; descricao?: string };
type Post = { texto: string; imagens?: ImagemPedida[]; visibilidade: Visibilidade };
type ImagemConferida = { origem: string; descricao?: string; bytes: Uint8Array; hash: string };

/** Os campos de entrada de preparar_post e publicar_post. No modo remoto, só existe "url". */
function camposDoPost(modo: Modo) {
    const url = z
        .string()
        .url()
        .optional()
        .describe('Link público (https) da imagem, ex.: https://raw.githubusercontent.com/voce/repo/main/print.png');
    const caminho = z
        .string()
        .optional()
        .describe('Caminho completo da imagem no computador, ex.: C:\\Users\\voce\\Pictures\\print.png');
    const imagem =
        modo === 'local'
            ? z.object({ caminho, url, descricao: z.string().optional().describe('Texto alternativo (acessibilidade) da imagem') })
            : z.object({ url, descricao: z.string().optional().describe('Texto alternativo (acessibilidade) da imagem') });
    return {
        texto: z.string().min(1).describe(`Texto do post, até ${LIMITE_CARACTERES} caracteres. Hashtags (#exemplo) continuam clicáveis.`),
        imagens: z
            .array(imagem)
            .max(LIMITE_IMAGENS)
            .optional()
            .describe(
                (modo === 'local'
                    ? 'Imagens opcionais (JPG, PNG ou GIF), cada uma com "caminho" (arquivo no PC) ou "url" (link https). '
                    : 'Imagens opcionais (JPG, PNG ou GIF), cada uma por "url" (link https público). Arquivos do computador não funcionam neste servidor remoto. ') +
                    'Uma imagem vira post com imagem; duas ou mais viram post com várias imagens.'
            ),
        visibilidade: z
            .enum(['PUBLIC', 'CONNECTIONS'])
            .default('PUBLIC')
            .describe('PUBLIC = qualquer pessoa; CONNECTIONS = só suas conexões')
    };
}

/** Confere pelos primeiros bytes se é mesmo JPG, PNG ou GIF. */
function formatoPelosBytes(b: Uint8Array): string | null {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'JPG';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'PNG';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'GIF';
    return null;
}

async function baixarImagem(url: string): Promise<Uint8Array> {
    let endereco: URL;
    try {
        endereco = new URL(url);
    } catch {
        throw new ErroLinkedIn(`Link de imagem inválido: ${url}`);
    }
    if (endereco.protocol !== 'https:') throw new ErroLinkedIn(`Use um link https para a imagem: ${url}`);
    const resp = await fetch(endereco, { redirect: 'follow', signal: AbortSignal.timeout(20_000) }).catch(e => {
        throw new ErroLinkedIn(`Não consegui baixar a imagem ${url}: ${e instanceof Error ? e.message : String(e)}`);
    });
    if (!resp.ok) throw new ErroLinkedIn(`Não consegui baixar a imagem ${url} (HTTP ${resp.status}). O link precisa ser público.`);
    const tamanho = Number(resp.headers.get('content-length') ?? 0);
    if (tamanho > LIMITE_BYTES_IMAGEM) throw new ErroLinkedIn(`A imagem ${url} passa de 20 MB.`);
    const bytes = new Uint8Array(await resp.arrayBuffer());
    if (bytes.byteLength > LIMITE_BYTES_IMAGEM) throw new ErroLinkedIn(`A imagem ${url} passa de 20 MB.`);
    return bytes;
}

async function lerImagemLocal(caminhoPedido: string): Promise<{ origem: string; bytes: Uint8Array }> {
    const caminho = isAbsolute(caminhoPedido) ? caminhoPedido : resolve(PASTA_PROJETO, caminhoPedido);
    if (!FORMATOS.has(extname(caminho).toLowerCase())) throw new ErroLinkedIn(`Formato não aceito em ${caminho}. Use JPG, PNG ou GIF.`);
    const info = await stat(caminho).catch(() => null);
    if (!info?.isFile()) throw new ErroLinkedIn(`Imagem não encontrada: ${caminho}`);
    if (info.size > LIMITE_BYTES_IMAGEM) throw new ErroLinkedIn(`A imagem ${caminho} passa de 20 MB.`);
    return { origem: caminho, bytes: new Uint8Array(await readFile(caminho)) };
}

/** Confere o post e calcula o código de confirmação, que muda se qualquer coisa do post mudar. */
async function conferirPost(post: Post, modo: Modo): Promise<{ imagens: ImagemConferida[]; codigo: string }> {
    if (post.texto.length > LIMITE_CARACTERES) {
        throw new ErroLinkedIn(`O texto tem ${post.texto.length} caracteres; o limite do LinkedIn é ${LIMITE_CARACTERES}.`);
    }
    const imagens: ImagemConferida[] = [];
    for (const img of post.imagens ?? []) {
        if (Boolean(img.caminho) === Boolean(img.url)) {
            throw new ErroLinkedIn(
                modo === 'local' ? 'Cada imagem precisa de "caminho" ou de "url" (só um dos dois).' : 'Cada imagem precisa de uma "url" (link https). Arquivos do computador não funcionam neste servidor remoto.'
            );
        }
        let lida: { origem: string; bytes: Uint8Array };
        if (img.caminho) {
            if (modo === 'remoto') {
                throw new ErroLinkedIn('Este servidor roda na internet e não enxerga arquivos do seu computador. Mande a imagem por "url" (link https).');
            }
            lida = await lerImagemLocal(img.caminho);
        } else {
            lida = { origem: img.url!, bytes: await baixarImagem(img.url!) };
        }
        if (!formatoPelosBytes(lida.bytes)) throw new ErroLinkedIn(`${lida.origem} não é JPG, PNG nem GIF.`);
        const hash = createHash('sha256').update(lida.bytes).digest('hex');
        imagens.push({ ...lida, descricao: img.descricao, hash });
    }
    const codigo = createHash('sha256')
        .update(JSON.stringify({ texto: post.texto, visibilidade: post.visibilidade, imagens: imagens.map(i => [i.hash, i.descricao ?? '']) }))
        .digest('hex')
        .slice(0, 8)
        .toUpperCase();
    return { imagens, codigo };
}

function texto(t: string) {
    return { content: [{ type: 'text' as const, text: t }] };
}

function erro(e: unknown) {
    const msg = e instanceof ErroLinkedIn ? e.message : `Erro inesperado: ${e instanceof Error ? e.message : String(e)}`;
    console.error(msg);
    return { content: [{ type: 'text' as const, text: msg }], isError: true };
}

export function createServer(modo: Modo): McpServer {
    const server = new McpServer({ name: 'mcp-linkedin', version: '0.2.0' });
    const campos = camposDoPost(modo);

    server.registerTool(
        'quem_sou_eu',
        {
            title: 'Quem sou eu no LinkedIn',
            description: 'Mostra de qual perfil do LinkedIn é o token configurado (nome, e-mail e o id usado como autor dos posts). Bom para testar se o token funciona.',
            annotations: { readOnlyHint: true, openWorldHint: true }
        },
        async () => {
            try {
                const p = await buscarPerfil();
                return texto(
                    [`Nome: ${p.nome ?? '(sem nome)'}`, `E-mail: ${p.email ?? '(escopo email não concedido)'}`, `Autor dos posts: ${p.urn}`].join('\n')
                );
            } catch (e) {
                return erro(e);
            }
        }
    );

    server.registerTool(
        'preparar_post',
        {
            title: 'Preparar post (não publica)',
            description:
                'Primeiro passo obrigatório antes de publicar. Confere o texto e as imagens, NÃO publica nada, e devolve uma prévia e um código de confirmação. ' +
                'Mostre a prévia completa ao usuário e pergunte se ele aprova. Só chame publicar_post depois que o usuário disser claramente que aprova esta versão.',
            inputSchema: z.object(campos),
            annotations: { readOnlyHint: true, openWorldHint: false }
        },
        async post => {
            try {
                const { imagens, codigo } = await conferirPost(post, modo);
                const linhas = [
                    'PRÉVIA DO POST (ainda não publicado)',
                    `Visibilidade: ${post.visibilidade === 'PUBLIC' ? 'pública' : 'só conexões'}`,
                    `Tamanho: ${post.texto.length}/${LIMITE_CARACTERES} caracteres`,
                    '',
                    '----- texto -----',
                    post.texto,
                    '-----------------'
                ];
                if (imagens.length) {
                    linhas.push('', `Imagens (${imagens.length}):`);
                    imagens.forEach((i, n) =>
                        linhas.push(`${n + 1}. ${i.origem} (${(i.bytes.byteLength / 1024).toFixed(0)} KB)${i.descricao ? ` — "${i.descricao}"` : ''}`)
                    );
                }
                linhas.push(
                    '',
                    `Código de confirmação: ${codigo}`,
                    'Peça a aprovação do usuário. Se ele pedir mudanças, chame preparar_post de novo (o código muda). ' +
                        'Só depois de um "sim" explícito, chame publicar_post com exatamente o mesmo conteúdo e este código.'
                );
                return texto(linhas.join('\n'));
            } catch (e) {
                return erro(e);
            }
        }
    );

    server.registerTool(
        'publicar_post',
        {
            title: 'Publicar post no LinkedIn',
            description:
                'Publica DE VERDADE no perfil pessoal do usuário no LinkedIn. Só use depois de preparar_post e depois que o usuário aprovar explicitamente a prévia nesta conversa. ' +
                'Envie exatamente o mesmo texto, imagens e visibilidade da prévia aprovada, mais o código de confirmação que preparar_post devolveu. Nunca publique por conta própria.',
            inputSchema: z.object({
                ...campos,
                codigo_confirmacao: z.string().describe('O código devolvido por preparar_post para esta versão exata do post')
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
        },
        async ({ codigo_confirmacao, ...post }) => {
            try {
                const { imagens, codigo } = await conferirPost(post, modo);
                if (codigo_confirmacao.trim().toUpperCase() !== codigo) {
                    return erro(
                        new ErroLinkedIn(
                            'O código de confirmação não bate com este conteúdo: o post mudou depois da prévia, ou a prévia não foi feita. ' +
                                'Chame preparar_post, mostre a nova prévia ao usuário e peça aprovação de novo. Nada foi publicado.'
                        )
                    );
                }
                const perfil = await buscarPerfil();
                const enviadas: { urn: string; alt?: string }[] = [];
                for (const img of imagens) {
                    console.error(`Enviando imagem ${img.origem}...`);
                    enviadas.push({ urn: await enviarImagem(perfil.urn, img.bytes, basename(img.origem)), alt: img.descricao });
                }
                const id = await criarPost({ autorUrn: perfil.urn, texto: post.texto, visibilidade: post.visibilidade, imagens: enviadas });
                return texto(`Publicado! Id do post: ${id}\nLink: https://www.linkedin.com/feed/update/${id}/`);
            } catch (e) {
                return erro(e);
            }
        }
    );

    return server;
}
