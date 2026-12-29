// Gera LICENCAS.md a partir das dependências de produção realmente instaladas: `node tools/licencas.mjs`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages;
const seen = new Map();
const visit = (from, name) => {
  let dir = from, key;
  for (;;) { key = `${dir ? `${dir}/` : ''}node_modules/${name}`; if (lock[key]) break; if (!dir) return; dir = dir.includes('/node_modules/') ? dir.slice(0, dir.lastIndexOf('/node_modules/')) : ''; }
  const p = lock[key].link ? lock[lock[key].resolved] : lock[key], path = lock[key].link ? lock[key].resolved : key;
  if (seen.has(path) || p.dev || !existsSync(path)) return;
  const pkg = JSON.parse(readFileSync(`${path}/package.json`, 'utf8'));
  seen.set(path, { name: pkg.name, version: pkg.version, license: typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? (/MIT License/i.test(existsSync(`${path}/LICENSE`) ? readFileSync(`${path}/LICENSE`, 'utf8') : '') ? 'MIT' : '?') });
  for (const d of Object.keys({ ...p.dependencies, ...p.peerDependencies })) visit(path, d);
};
for (const app of ['apps/server', 'apps/web']) for (const d of Object.keys(lock[app].dependencies)) visit(app, d);
const rows = [...seen.values()].filter((r) => !r.name.startsWith('@regnum/')).sort((a, b) => a.name.localeCompare(b.name));
const uniq = [...new Map(rows.map((r) => [`${r.name}@${r.version}`, r])).values()];
const count = {}; for (const r of uniq) count[r.license] = (count[r.license] ?? 0) + 1;
writeFileSync('LICENCAS.md', readFileSync('tools/licencas.base.md', 'utf8')
  .replace('{{RESUMO}}', Object.entries(count).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} (${n})`).join(', '))
  .replace('{{TABELA}}', ['| Pacote | Versão | Licença |', '|---|---|---|', ...uniq.map((r) => `| ${r.name} | ${r.version} | ${r.license} |`)].join('\n')));
console.log(uniq.length, 'pacotes', count);
