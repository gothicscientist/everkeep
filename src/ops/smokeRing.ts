/** `npm run smoke:ring [-- --linked]`. See docs/RING_EMULATOR.md. */
import { existsSync } from 'node:fs';
import { openTokenKey } from '../aws/kms.js';
import { loadConfig, loadDatabasePath, loadRingConfig, loadTokenKeyConfig } from '../config.js';
import { createTokenCipher } from '../crypto.js';
import { createLogger, secretSettings } from '../log.js';
import { openTokens } from '../ring/connections.js';
import { openSqliteStores } from '../store/sqlite.js';
import { type LinkedAccount, runSmoke } from './smoke.js';

const env = process.env;

async function lastLinked(): Promise<LinkedAccount> {
  const path = loadDatabasePath(env);
  if (!existsSync(path)) throw new Error('DATABASE_PATH names no file: run this on the server');
  const cipher = createTokenCipher(await openTokenKey(loadTokenKeyConfig(env)));
  const stores = openSqliteStores(path);
  try {
    stores.checkKey(cipher);
    const [latest] = (await stores.connections.list())
      .filter(({ status }) => status === 'active')
      .sort((a, b) => b.linkedAt - a.linkedAt);
    if (!latest) return undefined;
    const tokens = openTokens(cipher, latest.accountId, latest.sealedTokens);
    const usable = tokens.accessExpiresAt > Date.now() + 60_000;
    return {
      auth: usable
        ? { accessToken: tokens.accessToken, hardwareId: latest.hardwareId }
        : undefined,
    };
  } finally {
    stores.close();
  }
}

try {
  const config = loadConfig(env);
  const ring = loadRingConfig(env);
  if (!ring) throw new Error('RING_CLIENT_ID, RING_CLIENT_SECRET and RING_HMAC_KEY are not set');
  const linked = process.argv.includes('--linked');
  console.log(`Checking ${config.publicBaseUrl}\n`);
  const results = await runSmoke({ config, ring, linked: linked ? lastLinked : undefined });
  for (const { check, result, detail } of results) console.log(`${result}  ${check}: ${detail}`);

  if (results.some(({ result }) => result === 'FAIL')) {
    console.log('\nFix the failed checks first.');
    process.exitCode = 1;
  } else if (!linked) {
    console.log(`
Next, in the Ring console (https://developer.amazon.com/ring/console): your app, Test,
Test with Ring Emulator. Create a virtual user, a location and a camera, then press
Link account. Afterwards run: npm run smoke:ring -- --linked`);
  } else {
    console.log('\nNext: trigger a motion event on the virtual camera and look at the Clips page.');
  }
} catch (error) {
  createLogger({ secrets: secretSettings(env) }).error('smoke test could not run', {
    reason: error instanceof Error ? error.message : 'unknown',
  });
  process.exitCode = 1;
}
