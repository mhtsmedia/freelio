/* Sjekker at all JavaScript kan leses: filene i js/, sw.js og koden inne i HTML-sidene.
   Kjør:  node tools/sjekk-js.mjs */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let feil = 0, antall = 0;
const sjekk = (navn, kode, linje = 0) => {
  antall++;
  try { new vm.Script(kode, { filename: navn, lineOffset: linje }); } catch (e) { feil++; console.log('FEIL ' + String(e.stack).split('\n').slice(0, 4).join('\n     ')); }
};
for (const f of [...fs.readdirSync(path.join(root, 'js')).filter((x) => x.endsWith('.js')).map((x) => 'js/' + x), 'sw.js']) sjekk(f, fs.readFileSync(path.join(root, f), 'utf8'));
for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.html'))) {
  const t = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of t.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    const linje = t.slice(0, m.index).split('\n').length - 1, type = (m[1].match(/type="([^"]+)"/) || [])[1] || 'text/javascript';
    if (/\bsrc=/.test(m[1])) continue;
    if (type === 'application/ld+json') { antall++; try { JSON.parse(m[2]); } catch (e) { feil++; console.log(`FEIL ${f}:${linje + 1} strukturert data: ${e.message}`); } } else if (['text/javascript', 'text/freelio'].includes(type)) sjekk(f, m[2], linje);
  }
}
console.log(`${antall} skript sjekket, ${feil} feil`);
process.exit(feil ? 1 : 0);
