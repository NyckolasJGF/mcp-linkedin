// Ponto de entrada na Vercel. O vercel.json manda todos os endereços para cá,
// e src/http.ts decide o que fazer com cada um.

import { atender } from '../src/http.js';

export default {
    fetch(request: Request) {
        return atender(request);
    }
};
