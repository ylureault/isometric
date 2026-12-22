// Lance les scénarios navigateur, deux à la fois. `node tests/e2e/run.js voix ecran` pour en choisir.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const all = fs.readdirSync(__dirname).filter((f) => f.endsWith('.e2e.js')).map((f) => f.replace('.e2e.js', ''));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : all, bad = [];
const one = (name) => new Promise((ok) => {
  let out = ''; const t = Date.now(), p = spawn(process.execPath, [path.join(__dirname, name + '.e2e.js')]);
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => { if (code) bad.push(name); console.log(`\n=== ${name} (${Math.round((Date.now() - t) / 1000)} s)\n${out.trimEnd()}`); ok(); });
});
(async () => {
  const todo = wanted.slice(); await Promise.all([0, 1].map(async () => { while (todo.length) await one(todo.shift()); }));
  console.log(bad.length ? `\nÀ revoir : ${bad.join(', ')}` : `\n${wanted.length} scénarios, tout passe.`); process.exit(bad.length ? 1 : 0);
})();
