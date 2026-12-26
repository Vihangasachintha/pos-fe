import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const generator = fileURLToPath(new URL('../node_modules/openapi-typescript/bin/cli.js', import.meta.url));
const contracts = [
  ['../be/contracts/p11.openapi.json', 'src/app/api.generated.ts'],
  ['../be/contracts/identity.openapi.json', 'src/app/identity.generated.ts'],
  ['../be/contracts/administration.openapi.json', 'src/app/administration.generated.ts'],
  ['../be/contracts/catalogue.openapi.json', 'src/app/catalogue.generated.ts'],
  ['../be/contracts/receiving.openapi.json', 'src/app/receiving.generated.ts'],
  ['../be/contracts/stock-controls.openapi.json', 'src/app/stock-controls.generated.ts'],
  ['../be/contracts/sales-history.openapi.json', 'src/app/sales-history.generated.ts'],
];
for (const [source, destination] of contracts) {
  const result = spawnSync(process.execPath, [generator, source, '-o', destination, ...process.argv.slice(2)], {
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
