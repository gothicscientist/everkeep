/** Database backups by hand. See deploy/README.md. */
import { createS3Upload } from '../aws/s3.js';
import { openTokenKey } from '../aws/kms.js';
import { loadDatabaseBackupConfig, loadDatabasePath, loadTokenKeyConfig } from '../config.js';
import { createLogger, secretSettings } from '../log.js';
import { createDatabaseBackup, restoreDatabase, verifyBackup } from './databaseBackup.js';

const USAGE = `Usage:
  npm run db -- backup                      make an encrypted backup now
  npm run db -- verify <file>               open a backup and check all of it
  npm run db -- restore <file> [--replace]  put a backup in place (stop the server first)`;

const env = process.env;
const [command, file, option] = process.argv.slice(2);

async function main(): Promise<string> {
  const databasePath = loadDatabasePath(env);
  if (databasePath === ':memory:') throw new Error('DATABASE_PATH is not set');
  const key = await openTokenKey(loadTokenKeyConfig(env));

  if (command === 'backup' && !file) {
    const { folder, s3 } = loadDatabaseBackupConfig(env, databasePath);
    const backup = createDatabaseBackup({
      databasePath,
      folder,
      key,
      upload: s3 && createS3Upload(s3),
      logger: createLogger({ secrets: secretSettings(env) }),
    });
    return `Backed up to ${await backup.run()}`;
  }
  if (command === 'verify' && file && !option) {
    await verifyBackup(file, key);
    return 'The backup is whole and opens with this key.';
  }
  if (command === 'restore' && file && (!option || option === '--replace')) {
    const { folder } = loadDatabaseBackupConfig(env, databasePath);
    const replace = option !== undefined;
    const { old, records, repeated } = await restoreDatabase({ file, databasePath, key, folder, replace });
    return [
      'Restored.',
      `Deletion records found: ${records}. Accounts erased again: ${repeated}.`,
      ...(old ? [`The old database is at ${old} and is deleted after 13 days.`] : []),
    ].join('\n');
  }
  throw new Error(USAGE);
}

try {
  console.log(await main());
} catch (error) {
  console.error(error instanceof Error ? error.message : 'failed');
  process.exitCode = 1;
}
