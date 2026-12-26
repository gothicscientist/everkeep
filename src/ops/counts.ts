/** `npm run counts`: where customers drop off, as totals. See deploy/README.md. */
import { existsSync } from 'node:fs';
import { loadBillingConfig, loadDatabasePath } from '../config.js';
import { countCustomers, describeCounts } from './customerCounts.js';

try {
  const path = loadDatabasePath(process.env);
  if (!existsSync(path)) throw new Error('DATABASE_PATH names no file: run this on the server');
  console.log(describeCounts(countCustomers(path, Date.now())));
  if (loadBillingConfig(process.env).testAccountIds.length > 0) {
    console.log('Test accounts are included, with their made-up plans.');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'failed');
  process.exitCode = 1;
}
