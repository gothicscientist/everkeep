// Preserve the standalone Windows builder's optional server prompt.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { serverUrl } from '../../dist/companion/sync.js';
import { buildWindows } from '../build-all.mjs';

const { values } = parseArgs({ options: { server: { type: 'string' }, out: { type: 'string' } } });
const root = resolve(import.meta.dirname, '../..');
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const address = values.server ? serverUrl(values.server) : '';
const path = await buildWindows(address, resolve(values.out ?? resolve(root, 'out')), version);
process.stdout.write(path + '\n');
