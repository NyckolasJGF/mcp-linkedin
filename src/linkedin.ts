// Tudo o que conversa com a API do LinkedIn fica neste arquivo.
// Documentação oficial usada:
//  - Perfil:  https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2
//  - Imagens: https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
//  - Posts:   https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api

const API = 'https://api.linkedin.com';

// Versão da API (AAAAMM). O LinkedIn desativa versões depois de cerca de um ano;
// se der erro de versão, troque LINKEDIN_VERSION no arquivo .env.
const VERSAO_PADRAO = '202611';

export class ErroLinkedIn extends Error {}

function token(): string {
    const t = process.env.LINKEDIN_ACCESS_TOKEN?.trim();
    if (!t) {
        throw new ErroLinkedIn(
            'LINKEDIN_ACCESS_TOKEN não está definido. No seu PC: crie o arquivo .env na pasta mcp-linkedin (copiando o .env.example) e coloque o token lá. ' +
                'Na Vercel: adicione a variável em Settings → Environment Variables e faça um novo deploy.'
        );
    }
    return t;
}

function cabecalhosRest(): Record<string, string> {
    return {
        Authorization: `Bearer ${token()}`,
        'LinkedIn-Version': process.env.LINKEDIN_VERSION?.trim() || VERSAO_PADRAO,
        'X-Restli-Protocol-Version': '2.0.0'
    };
}

async function falhou(resp: Response, etapa: string): Promise<never> {
    const corpo = (await resp.text()).slice(0, 500);
    let dica = '';
    if (resp.status === 401) dica = ' O token expirou ou é inválido: gere um novo no OAuth 2.0 tools e atualize o .env (ou a variável na Vercel).';
    if (resp.status === 403) dica = ' O token não tem a permissão necessária (confira os escopos openid, profile e w_member_social).';
    if (resp.status === 426 || /version/i.test(corpo)) dica += ' Talvez a versão da API tenha sido desativada: ajuste LINKEDIN_VERSION no .env.';
    if (resp.status === 429) dica = ' Limite diário de chamadas atingido. Tente de novo amanhã.';
    throw new ErroLinkedIn(`Falha ao ${etapa} (HTTP ${resp.status}).${dica}\nResposta do LinkedIn: ${corpo}`);
}

export type Perfil = { sub: string; nome?: string; email?: string; foto?: string; urn: string };

/** GET /v2/userinfo: quem é o dono do token. O "sub" vira o autor dos posts. */
export async function buscarPerfil(): Promise<Perfil> {
    const resp = await fetch(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token()}` } });
    if (!resp.ok) await falhou(resp, 'ler seu perfil');
    const dados = (await resp.json()) as { sub: string; name?: string; email?: string; picture?: string };
    return { sub: dados.sub, nome: dados.name, email: dados.email, foto: dados.picture, urn: `urn:li:person:${dados.sub}` };
}

/** Sobe uma imagem pela Images API e devolve o URN (urn:li:image:...). */
export async function enviarImagem(autorUrn: string, bytes: Uint8Array, nome: string): Promise<string> {
    const resp = await fetch(`${API}/rest/images?action=initializeUpload`, {
        method: 'POST',
        headers: { ...cabecalhosRest(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ initializeUploadRequest: { owner: autorUrn } })
    });
    if (!resp.ok) await falhou(resp, 'preparar o envio da imagem');
    const { value } = (await resp.json()) as { value: { uploadUrl: string; image: string } };

    const envio = await fetch(value.uploadUrl, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/octet-stream' },
        body: bytes as BodyInit
    });
    if (!envio.ok) await falhou(envio, `enviar a imagem ${nome}`);
    return value.image;
}

export type Visibilidade = 'PUBLIC' | 'CONNECTIONS';

/** POST /rest/posts: cria o post e devolve o URN dele (vem no cabeçalho x-restli-id). */
export async function criarPost(opcoes: {
    autorUrn: string;
    texto: string;
    visibilidade: Visibilidade;
    imagens: { urn: string; alt?: string }[];
}): Promise<string> {
    const corpo: Record<string, unknown> = {
        author: opcoes.autorUrn,
        commentary: paraLittleText(opcoes.texto),
        visibility: opcoes.visibilidade,
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false
    };
    if (opcoes.imagens.length === 1) {
        const [img] = opcoes.imagens;
        corpo.content = { media: { id: img.urn, ...(img.alt ? { altText: img.alt } : {}) } };
    } else if (opcoes.imagens.length > 1) {
        corpo.content = {
            multiImage: { images: opcoes.imagens.map(i => ({ id: i.urn, ...(i.alt ? { altText: i.alt } : {}) })) }
        };
    }

    const resp = await fetch(`${API}/rest/posts`, {
        method: 'POST',
        headers: { ...cabecalhosRest(), 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo)
    });
    if (!resp.ok) await falhou(resp, 'publicar o post');
    return resp.headers.get('x-restli-id') ?? '(o LinkedIn não devolveu o id)';
}

/**
 * O campo "commentary" usa o formato "little text" do LinkedIn: caracteres como ( ) [ ] { } < > @ # * _ ~ | \
 * precisam de barra invertida, senão o post pode sair cortado. Hashtags (#palavra) viram o modelo oficial
 * {hashtag|\#|palavra} para continuarem clicáveis.
 */
export function paraLittleText(texto: string): string {
    const escapar = (s: string) => s.replace(/[\\|{}@\[\]()<>#*_~]/g, c => `\\${c}`);
    let saida = '';
    let ultimo = 0;
    for (const m of texto.matchAll(/(^|[^\p{L}\p{N}_])#([\p{L}\p{N}]+)/gu)) {
        const inicioHashtag = m.index! + m[1].length;
        saida += escapar(texto.slice(ultimo, inicioHashtag)) + `{hashtag|\\#|${m[2]}}`;
        ultimo = inicioHashtag + 1 + m[2].length;
    }
    return saida + escapar(texto.slice(ultimo));
}
