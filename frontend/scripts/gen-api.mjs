// Gera os tipos da API a partir do OpenAPI do backend (drf-spectacular):
//   1. backend → src/api/schema.yaml (manage.py spectacular, sem banco de dados)
//   2. schema.yaml → src/api/schema.d.ts (openapi-typescript)
// Os dois arquivos são versionados; o CI roda este script e falha se houver diferença.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = resolve(frontend, '..');
const schema = resolve(frontend, 'src/api/schema.yaml');
const tipos = resolve(frontend, 'src/api/schema.d.ts');

// Valores fictícios só para carregar os settings de teste: o spectacular não abre conexão
// com o banco. Variáveis já definidas (ex.: pelo .env ou pelo CI) têm precedência.
const env = {
  ...process.env,
  DJANGO_SECRET_KEY: process.env.DJANGO_SECRET_KEY || 'gen-api-somente-schema',
  DATABASE_URL: process.env.DATABASE_URL || 'postgres://schema:schema@localhost:5432/schema',
};

console.log('→ Gerando src/api/schema.yaml a partir do backend…');
execFileSync(
  'uv',
  [
    'run',
    'python',
    'manage.py',
    'spectacular',
    '--settings=config.settings.test',
    '--validate',
    '--fail-on-warn',
    '--file',
    schema,
  ],
  { cwd: raiz, env, stdio: 'inherit' },
);

console.log('→ Gerando src/api/schema.d.ts…');
execFileSync('pnpm', ['exec', 'openapi-typescript', schema, '--output', tipos], {
  cwd: frontend,
  stdio: 'inherit',
});
