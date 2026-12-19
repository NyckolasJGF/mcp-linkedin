import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

import { buscarPerfil, criarPost, enviarImagem, ErroLinkedIn, type Visibilidade } from './linkedin.js';

// Lê o .env da pasta do projeto, não importa de onde o servidor foi iniciado
// (o Claude Desktop inicia o servidor a partir de outra pasta).
const PASTA_PROJETO = fileURLToPath(new URL('..', import.meta.url));
const ARQUIVO_ENV = resolve(PASTA_PROJETO, '.env');
if (existsSync(ARQUIVO_ENV)) process.loadEnvFile(ARQUIVO_ENV);

const LIMITE_CARACTERES = 3000;
const LIMITE_IMAGENS = 20;
const FORMATOS = new Set(['.jpg', '.jpeg', '.png', '.gif']);

// ---------- Entradas compartilhadas pelas tools preparar_post e publicar_post ----------

const camposDoPost = {
    texto: z.string().min(1).describe(`Texto do post, até ${LIMITE_CARACTERES} caracteres. Hashtags (#exemplo) continuam clicáveis.`),
    imagens: z
        .array(
            z.object({
                caminho: z.string().describe('Caminho completo da imagem no computador, ex.: C:\\Users\\voce\\Pictures\\print.png'),
                descricao: z.string().optional().describe('Texto alternativo (acessibilidade) da imagem')
            })
        )
        .max(LIMITE_IMAGENS)
        .optional()
        .describe('Imagens opcionais (JPG, PNG ou GIF). Uma imagem vira post com imagem; duas ou mais viram post com várias imagens.'),
    visibilidade: z
        .enum(['PUBLIC', 'CONNECTIONS'])
        .default('PUBLIC')
        .describe('PUBLIC = qualquer pessoa; CONNECTIONS = só suas conexões')
};

type Post = { texto: string; imagens?: { caminho: string; descricao?: string }[]; visibilidade: Visibilidade };
type ImagemConferida = { caminho: string; descricao?: string; bytes: number; hash: string };

/** Confere o post e calcula o código de confirmação, que muda se qualquer coisa do post mudar. */
async function conferirPost(post: Post): Promise<{ imagens: ImagemConferida[]; codigo: string }> {
    if (post.texto.length > LIMITE_CARACTERES) {
        throw new ErroLinkedIn(`O texto tem ${post.texto.length} caracteres; o limite do LinkedIn é ${LIMITE_CARACTERES}.`);
    }
    const imagens: ImagemConferida[] = [];
    for (const img of post.imagens ?? []) {
        const caminho = isAbsolute(img.caminho) ? img.caminho : resolve(PASTA_PROJETO, img.caminho);
        const ext = extname(caminho).toLowerCase();
        if (!FORMATOS.has(ext)) throw new ErroLinkedIn(`Formato não aceito em ${caminho}. Use JPG, PNG ou GIF.`);
        const info = await stat(caminho).catch(() => null);
        if (!info?.isFile()) throw new ErroLinkedIn(`Imagem não encontrada: ${caminho}`);
        const hash = createHash('sha256').update(await readFile(caminho)).digest('hex');
        imagens.push({ caminho, descricao: img.descricao, bytes: info.size, hash });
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

// ---------- Servidor ----------

function createServer(): McpServer {
    const server = new McpServer({ name: 'mcp-linkedin', version: '0.1.0' });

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
            inputSchema: z.object(camposDoPost),
            annotations: { readOnlyHint: true, openWorldHint: false }
        },
        async post => {
            try {
                const { imagens, codigo } = await conferirPost(post);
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
                        linhas.push(`${n + 1}. ${i.caminho} (${(i.bytes / 1024).toFixed(0)} KB)${i.descricao ? ` — "${i.descricao}"` : ''}`)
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
                ...camposDoPost,
                codigo_confirmacao: z.string().describe('O código devolvido por preparar_post para esta versão exata do post')
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
        },
        async ({ codigo_confirmacao, ...post }) => {
            try {
                const { imagens, codigo } = await conferirPost(post);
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
                    console.error(`Enviando imagem ${img.caminho}...`);
                    enviadas.push({ urn: await enviarImagem(perfil.urn, img.caminho), alt: img.descricao });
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

void serveStdio(createServer);
console.error(`Servidor mcp-linkedin rodando via stdio${process.env.LINKEDIN_ACCESS_TOKEN ? '' : ' (atenção: LINKEDIN_ACCESS_TOKEN não definido)'}`);
