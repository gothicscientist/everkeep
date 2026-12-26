/** `npm run staging [command]`. See deploy/README.md. */
import { execFile, spawn } from 'node:child_process';
import { resolve4, resolveNs } from 'node:dns/promises';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { type Aws, AwsError, COMMANDS, REGION, runStaging } from './staging.js';

const run = promisify(execFile);

function findAws(): string {
  if (process.env.AWS_CLI) return process.env.AWS_CLI;
  // Windows installers do not always put it on the PATH.
  const places = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'), process.env.ProgramFiles];
  const found = places
    .flatMap((place) => (place ? [join(place, 'Amazon', 'AWSCLIV2', 'aws.exe')] : []))
    .find((path) => existsSync(path));
  return found ?? 'aws';
}

const program = findAws();
const aws: Aws = async (args, input) => {
  // Only this user can read the folder. It is gone before the next step.
  const folder = input && mkdtempSync(join(tmpdir(), 'everkeep-'));
  try {
    const extra: string[] = [];
    if (folder) {
      const file = join(folder, 'input.json');
      writeFileSync(file, JSON.stringify(input), { mode: 0o600 });
      extra.push('--cli-input-json', `file://${file}`);
    }
    const { stdout } = await run(program, [...args, ...extra, '--output', 'json', '--no-cli-pager'], {
      env: {
        ...process.env,
        AWS_PROFILE: process.env.AWS_PROFILE ?? 'everkeep',
        AWS_REGION: REGION,
        AWS_DEFAULT_REGION: REGION,
      },
      maxBuffer: 16 * 1024 * 1024,
      timeout: 2 * 60_000,
      windowsHide: true,
    });
    return stdout.trim() ? JSON.parse(stdout) : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new AwsError('NoCli', 'the AWS CLI is not installed (https://aws.amazon.com/cli/)');
    }
    const text = String((error as { stderr?: string }).stderr ?? '').trim();
    const code = /An error occurred \((\w+)\)/.exec(text)?.[1] ?? 'Failed';
    // An answer about the input could repeat a setting.
    if (input && args[1] === 'put-parameter') throw new AwsError(code, `${args.join(' ')}: ${code}`);
    throw new AwsError(code, text.replace(/^aws: \[ERROR\]: /, '') || `${args.slice(0, 2).join(' ')} failed`);
  } finally {
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
};

/** Nothing there is an answer. No connection is not. */
async function lookUp(question: Promise<string[]>): Promise<string[]> {
  try {
    return await question;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOTFOUND' || code === 'ENODATA') return [];
    throw error;
  }
}

const settingsPath = process.env.STAGING_SETTINGS || join(homedir(), '.everkeep', 'staging.env');
const templatePath = resolve('deploy', 'cloudformation.yaml');
const [name = 'check', ...rest] = process.argv.slice(2);
const command = COMMANDS.find((known) => known === name);

try {
  if (!command || rest.length > 0) throw new Error(`Give one of these commands: ${COMMANDS.join(', ')}`);

  // Closing the window counts as well, but Windows then leaves only a few seconds.
  const interrupt = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (interrupt.signal.aborted) {
        console.error('The server may still be on. It turns itself off after 20 minutes without use.');
        process.exit(1);
      }
      interrupt.abort();
    });
  }
  process.exitCode = await runStaging(
    {
      aws,
      settings: existsSync(settingsPath) ? readFileSync(settingsPath, 'utf8') : undefined,
      settingsPath,
      template: readFileSync(templatePath, 'utf8'),
      templatePath,
      stackPolicy: readFileSync(resolve('deploy', 'stack-policy.json'), 'utf8'),
      nameServers: (domain) => lookUp(resolveNs(domain)),
      addresses: (host) => lookUp(resolve4(host)),
      answers: async (url) => {
        try {
          const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
          await response.body?.cancel();
          return response.status === 200;
        } catch {
          return false;
        }
      },
      smokeTest: (baseUrl, hmacKey) =>
        new Promise((done, failed) => {
          const child = spawn(
            process.execPath,
            [resolve('deploy', 'smoke-test.mjs'), '--base-url', baseUrl, '--expect-signed'],
            { env: { ...process.env, RING_HMAC_KEY: hmacKey }, stdio: 'inherit' },
          );
          child.on('error', failed);
          child.on('exit', (code) => done(code === 0));
        }),
      say: (line) => console.log(line),
      sleep: (ms) => sleep(ms),
      now: Date.now,
      interrupted: interrupt.signal,
    },
    command,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : 'failed');
  process.exitCode = 1;
}
