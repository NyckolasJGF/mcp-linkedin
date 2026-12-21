// Teste rápido (smoke test): liga o servidor em modo local (stdio), faz o
// "aperto de mão" do MCP e confere se as 3 tools aparecem. Não chama o LinkedIn.
//
// Uso:
//   node scripts/smoke-test.mjs                                    -> testa com npx tsx src/index.ts
//   node scripts/smoke-test.mjs docker run -i --rm mcp-linkedin    -> testa o container
import { spawn } from 'node:child_process';

const comando = process.argv.length > 2 ? process.argv.slice(2) : ['npx', 'tsx', 'src/index.ts'];
const esperadas = ['preparar_post', 'publicar_post', 'quem_sou_eu'];

const filho = spawn(comando[0], comando.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
const enviar = (msg) => filho.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');

const tempo = setTimeout(() => falhar('o servidor não respondeu em 30 segundos'), 30_000);
function falhar(motivo) {
    console.error(`FALHOU: ${motivo}`);
    filho.kill();
    process.exit(1);
}

let buffer = '';
filho.stdout.on('data', (pedaco) => {
    buffer += pedaco;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
        const linha = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!linha) continue;
        const msg = JSON.parse(linha);
        if (msg.id === 1) {
            if (msg.error) falhar(`initialize deu erro: ${JSON.stringify(msg.error)}`);
            enviar({ method: 'notifications/initialized' });
            enviar({ id: 2, method: 'tools/list' });
        } else if (msg.id === 2) {
            const nomes = (msg.result?.tools ?? []).map((t) => t.name).sort();
            if (JSON.stringify(nomes) !== JSON.stringify(esperadas)) falhar(`tools esperadas ${esperadas}, veio ${nomes}`);
            console.error(`OK: o servidor respondeu com as tools ${nomes.join(', ')}`);
            clearTimeout(tempo);
            filho.stdin.end();
            filho.kill();
            process.exit(0);
        }
    }
});
filho.on('exit', (codigo) => falhar(`o servidor fechou antes da hora (código ${codigo})`));

enviar({
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke-test', version: '1.0.0' } }
});
