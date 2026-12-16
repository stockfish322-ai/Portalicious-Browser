// Turns the clippyjs agent modules (ESM with base64 assets) into the classic
// loader format: agent.js, sounds-mp3.js and map.png for each character.
// Source: the clippyjs 0.0.3 npm package. Run: node scripts/build-clippy-assets.mjs <clippyjs dist/agents dir>

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const sourceDir = process.argv[2];
const outDir = path.join(process.cwd(), 'app', 'public', 'vendor', 'clippy', 'agents');
const characters = [
  ['clippy', 'Clippy'],
  ['merlin', 'Merlin'],
  ['rover', 'Rover'],
];

for (const [folder, name] of characters) {
  const dir = path.join(sourceDir, folder);
  const agent = (await import(pathToFileURL(path.join(dir, 'agent.mjs')).href)).default;
  const sounds = (await import(pathToFileURL(path.join(dir, 'sounds-mp3.mjs')).href)).default;
  const mapData = (await import(pathToFileURL(path.join(dir, 'map.mjs')).href)).default;

  const target = path.join(outDir, name);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'agent.js'), `clippy.ready(${JSON.stringify(name)}, ${JSON.stringify(agent)});`);
  fs.writeFileSync(path.join(target, 'sounds-mp3.js'), `clippy.soundsReady(${JSON.stringify(name)}, ${JSON.stringify(sounds)});`);
  const base64 = String(mapData).split(',')[1] || '';
  fs.writeFileSync(path.join(target, 'map.png'), Buffer.from(base64, 'base64'));
  console.log(name, 'map.png', fs.statSync(path.join(target, 'map.png')).size, 'bytes');
}
