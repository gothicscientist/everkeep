// Makes the NAS download: a zip with everything but the official Node.js image.
// Run after `npm ci` and `npm run build`:
//   node companion/nas/build-package.mjs --server https://<everkeep-host> [--out <folder>]
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { serverUrl } from '../../dist/companion/sync.js';
import { createZip } from '../../dist/incidents/zip.js';

const here = import.meta.dirname;
const root = resolve(here, '../..');
const { values } = parseArgs({
  options: { server: { type: 'string' }, out: { type: 'string', default: join(root, 'out') } },
});
if (!values.server) throw new Error('Needs --server https://<everkeep-host>');

const text = (name) => readFileSync(join(here, name), 'utf8');
const template = text('docker-compose.yml');
const compose = template.replace('https://everkeep.invalid', serverUrl(values.server));
if (compose === template) throw new Error('docker-compose.yml has no address to fill in');

const image = compose.match(/^ *image: (node:\S+@sha256:[a-f0-9]{64})$/m)?.[1];
if (!image) throw new Error('Missing pinned Node image');
const instructions = text('Read me first.txt').replace('{{NODE_IMAGE}}', image);
const program = join(root, 'dist', 'companion');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const entries = [
  ['docker-compose.yml', compose],
  ['Read me first.txt', instructions.replaceAll('\n', '\r\n')],
  // Synology does not make missing folders. Unpacked, they belong to the customer.
  ['clips/', ''],
  ['config/', ''],
  ['app/', ''],
  ['app/package.json', '{"type":"module"}'],
  ...readdirSync(program)
    .filter((name) => name.endsWith('.js') && name !== 'packages.js')
    .sort()
    .map((name) => [`app/dist/companion/${name}`, readFileSync(join(program, name))]),
].map(([name, data]) => ({ name: `Everkeep/${name}`, data: Buffer.from(data), mtime: 0 }));

const zip = createZip(entries);
const path = join(resolve(values.out), `Everkeep-${version}-nas.zip`);
mkdirSync(values.out, { recursive: true });
writeFileSync(path, zip);
writeFileSync(
  `${path}.sha256`,
  `${createHash('sha256').update(zip).digest('hex')}  ${basename(path)}\n`,
);
process.stdout.write(`${path}\n`);
