import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
function modules(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory()
      ? modules(file)
      : /\.m?js$/.test(entry.name)
        ? [file]
        : [];
  });
}
const files = [
  'index.js',
  ...['app', 'public', 'shared', 'scripts'].flatMap(modules),
];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], {
    stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(`Синтаксис проверен: ${files.length} модулей.`);
