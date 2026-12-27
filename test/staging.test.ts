import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  AwsError,
  checkSettings,
  type Command,
  formatSettings,
  runStaging,
  type StagingDeps,
} from '../src/ops/staging.js';

const IP = '203.0.113.7';
const KEY = 'ssh-ed25519 AAAAC3Nza everkeep-server';
const HOST = 'staging.example.com';
const PLACE = `HOST=${HOST}
EMAIL_DOMAIN=${HOST}
ALARM_EMAIL=alarms@example.com
`;
const COMPANY = `COMPANY_LEGAL_NAME=Example LLC
COMPANY_POSTAL_ADDRESS='1 Main St #4, Dover, DE 19901'
COMPANY_STATE=Delaware
COMPANY_SINCE_YEAR=2026
CONTACT_EMAIL_DOMAIN=example.com
PAGES_EFFECTIVE_DATE=2026-12-25
`;
const SECRETS = `RING_CLIENT_ID=ring-id-value
RING_CLIENT_SECRET=ring-secret-value
RING_HMAC_KEY=ring-hmac-value
GOOGLE_CLIENT_ID=google-id-value
GOOGLE_CLIENT_SECRET=google-secret-value
SES_FROM_EMAIL=hello@staging.example.com
`;

/** Calls that change something or start costs. All others may be made by a check. */
const CHANGES = [
  'create-stack',
  'put-parameter',
  'send-command',
  'generate-data-key-without-plaintext',
  'start-instances',
  'stop-instances',
];
const NOW = Date.UTC(2026, 11, 16);
const MADE = { status: 'CREATE_COMPLETE', parameters: { Mode: 'staging', Host: HOST, EmailDomain: HOST } };

interface World {
  settings: string | undefined;
  signedIn: boolean;
  stack?: { status: string; parameters: Record<string, string> };
  stackFails?: boolean;
  stored?: string;
  server: 'running' | 'stopped';
  /** The parent domain points to the zone of the host. */
  delegated: boolean;
  registered: boolean;
  /** In USD, as the budget shows it. */
  spent: string | undefined;
  hoursRun: number;
  /** The server does not turn itself off when it is told to. */
  hangs?: boolean;
  /** Ctrl+C is pressed during this call. */
  interruptAt?: string;
  database: boolean;
  github: boolean;
  releaseOk: boolean;
  saversOk: boolean;
  refused: boolean;
  smokeOk: boolean;
  putFails?: boolean;
}

/** A stand-in for AWS, DNS and the server. */
function world(overrides: Partial<World> = {}) {
  const state: World = {
    settings: PLACE + COMPANY + SECRETS,
    signedIn: true,
    server: overrides.stack ? 'stopped' : 'running',
    delegated: true,
    registered: true,
    spent: '0.0',
    hoursRun: 0,
    database: false,
    github: true,
    releaseOk: true,
    saversOk: true,
    refused: false,
    smokeOk: true,
    ...overrides,
  };
  const calls: { name: string; args: string[]; input?: Record<string, unknown> }[] = [];
  const said: string[] = [];
  const smoke: string[] = [];
  const interrupt = new AbortController();
  let clock = NOW;
  let output: { Status: string; StandardOutputContent: string } | undefined;

  const answer = (name: string, args: string[], input: Record<string, unknown> = {}): unknown => {
    switch (name) {
      case 'get-caller-identity':
        if (!state.signedIn) throw new AwsError('ExpiredToken', 'the sign-in has ended');
        return { Account: '123456789012' };
      case 'describe-budgets':
        return {
          Budgets: [
            { BudgetName: 'Yearly', BudgetType: 'COST', TimeUnit: 'ANNUALLY', BudgetLimit: { Amount: '1', Unit: 'USD' } },
            {
              BudgetName: 'Monthly',
              BudgetType: 'COST',
              TimeUnit: 'MONTHLY',
              BudgetLimit: { Amount: '4.0', Unit: 'USD' },
              CalculatedSpend: { ...(state.spent !== undefined && { ActualSpend: { Amount: state.spent } }) },
            },
          ],
        };
      case 'get-metric-statistics': {
        // All in the first five days of the month.
        const first = args.includes('2026-12-01T00:00:00.000Z');
        return { Datapoints: Array.from({ length: first ? state.hoursRun * 12 : 0 }, () => ({})) };
      }
      case 'describe-instances':
        return {
          Reservations: [
            {
              Instances: [
                {
                  State: { Name: state.server },
                  LaunchTime: new Date(NOW).toISOString(),
                  ...(state.server === 'running' && { PublicIpAddress: IP }),
                },
              ],
            },
          ],
        };
      case 'start-instances':
        state.server = 'running';
        return {};
      case 'stop-instances':
        state.server = 'stopped';
        return {};
      case 'list-resource-record-sets':
        // The guard in the template keeps this right.
        return {
          ResourceRecordSets: [
            { Name: `${HOST}.`, Type: 'SOA', ResourceRecords: [{ Value: 'soa' }] },
            ...(state.server === 'running'
              ? [{ Name: `${HOST}.`, Type: 'A', ResourceRecords: [{ Value: IP }] }]
              : []),
          ],
        };
      case 'describe-stacks':
        if (!state.stack) throw new AwsError('ValidationError', 'Stack with id everkeep does not exist');
        return {
          Stacks: [
            {
              StackStatus: state.stack.status,
              Parameters: Object.entries(state.stack.parameters).map(([ParameterKey, ParameterValue]) => ({
                ParameterKey,
                ParameterValue,
              })),
              Outputs: [
                { OutputKey: 'NameServers', OutputValue: 'ns-1.awsdns.com ns-2.awsdns.net' },
              ],
            },
          ],
        };
      case 'create-stack': {
        const parameters = input.Parameters as { ParameterKey: string; ParameterValue: string }[];
        state.stack = {
          status: state.stackFails ? 'ROLLBACK_COMPLETE' : 'CREATE_COMPLETE',
          parameters: Object.fromEntries(parameters.map((p) => [p.ParameterKey, p.ParameterValue])),
        };
        return {};
      }
      case 'describe-stack-events':
        return {
          StackEvents: [
            { ResourceStatus: 'CREATE_FAILED', LogicalResourceId: 'Role', ResourceStatusReason: 'cancelled' },
            { ResourceStatus: 'CREATE_FAILED', LogicalResourceId: 'Server', ResourceStatusReason: 'no room' },
          ],
        };
      case 'describe-stack-resource':
        return { StackResourceDetail: { PhysicalResourceId: `id-of-${args.at(-1)}` } };
      case 'get-parameter':
        if (state.stored === undefined) throw new AwsError('ParameterNotFound', 'not found');
        return { Parameter: { Value: state.stored } };
      case 'put-parameter':
        if (state.putFails) throw new AwsError('AccessDenied', 'ssm put-parameter: AccessDenied');
        state.stored = String(input.Value);
        return {};
      case 'generate-data-key-without-plaintext':
        return { CiphertextBlob: 'wrapped-key-value' };
      case 'describe-instance-information':
        return { InstanceInformationList: [{ PingStatus: 'Online', LastPingDateTime: new Date(clock).toISOString() }] };
      case 'send-command': {
        const { commands } = input.Parameters as { commands: string[] };
        if (commands.some((line) => line.includes('everkeep-stop')) && !state.hangs) state.server = 'stopped';
        const isRelease = commands.some((line) => line.includes('sudo everkeep-release'));
        const isSavers = commands.some((line) => line.includes('build-all.mjs'));
        output = isSavers
          ? {
              Status: state.saversOk ? 'Success' : 'Failed',
              StandardOutputContent: state.saversOk ? 'programs made\n' : 'no room on the disk\n',
            }
          : isRelease
          ? {
              Status: state.releaseOk ? 'Success' : 'Failed',
              StandardOutputContent: state.releaseOk ? '==> Live: abc123\n' : 'FAILED: No backup\n',
            }
          : {
              Status: 'Success',
              StandardOutputContent: [
                'setup=done',
                ...(state.database ? ['database=yes'] : []),
                ...(state.github ? ['github=yes'] : []),
                KEY,
              ].join('\n'),
            };
        return { Command: { CommandId: 'command' } };
      }
      case 'get-command-invocation':
        return state.refused ? { Status: 'Failed', StatusDetails: 'AccessDenied', StandardOutputContent: '' } : output;
      case 'get-account':
        return { ProductionAccessEnabled: false };
      default:
        return {};
    }
  };

  const deps: StagingDeps = {
    aws: async (args, input) => {
      const name = args[1]!;
      calls.push({ name, args, input });
      if (name === state.interruptAt) interrupt.abort();
      return answer(name, args, input);
    },
    settings: state.settings,
    settingsPath: '/home/me/.everkeep/staging.env',
    template: 'the template',
    templatePath: '/repo/deploy/cloudformation.yaml',
    stackPolicy: 'the policy',
    nameServers: async (domain) => {
      if (domain === HOST) return state.delegated ? ['NS-1.awsdns.com.'] : [];
      return state.registered && ['example.com', 'geteverkeep.app'].includes(domain) ? ['ns.other.com'] : [];
    },
    addresses: async () => [IP],
    answers: async () => true,
    smokeTest: async (baseUrl) => {
      smoke.push(baseUrl);
      if (state.interruptAt === 'smoke') interrupt.abort();
      return state.smokeOk;
    },
    say: (line) => said.push(line),
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    interrupted: interrupt.signal,
  };
  const run = async (command: Command) => {
    said.length = 0;
    calls.length = 0;
    deps.settings = state.settings;
    const code = await runStaging(deps, command);
    return { code, text: said.join('\n') };
  };
  const changes = () => calls.map(({ name }) => name).filter((name) => CHANGES.includes(name));
  return { state, calls, smoke, run, changes };
}

describe('the staging check', () => {
  it('names everything that is missing, and changes nothing', async () => {
    const { run, changes } = world({ settings: undefined });
    const { code, text } = await run('check');
    expect(code).toBe(1);
    for (const name of ['Settings file', 'HOST', 'EMAIL_DOMAIN', 'ALARM_EMAIL', 'RING_HMAC_KEY', 'GOOGLE_CLIENT_ID', 'COMPANY_STATE', 'SES_FROM_EMAIL']) {
      expect(text).toContain(name);
    }
    expect(text).toContain('Not ready to deploy.');
    expect(changes()).toEqual([]);
  });

  it('is ready with only a place, because keys can come later', async () => {
    const { run, changes } = world({ settings: PLACE });
    const { code, text } = await run('check');
    expect(code).toBe(0);
    expect(text).toContain('Nothing stops a deploy.');
    expect(text).toContain('Ring keys: RING_CLIENT_ID, RING_CLIENT_SECRET, RING_HMAC_KEY');
    expect(changes()).toEqual([]);
  });

  it.each([
    ['nobody owns the domain', { registered: false }, 'nobody has registered'],
    ['the email domain is outside its zone', { settings: PLACE.replace(`EMAIL_DOMAIN=${HOST}`, 'EMAIL_DOMAIN=example.com') }, 'EMAIL_DOMAIN must be HOST'],
    ['the costs are not known', { spent: undefined }, 'Could not read the costs'],
    ['the server is the one that is always on', { stack: { ...MADE, parameters: { ...MADE.parameters, Mode: 'launch' } } }, 'only for staging'],
    ['the sign-in has ended', { signedIn: false }, 'the sign-in has ended'],
    ['a name is misspelled', { settings: `${PLACE}RING_SECRET=x` }, 'RING_SECRET'],
    ['only half of the Ring keys are there', { settings: `${PLACE}RING_CLIENT_ID=x` }, 'RING_CLIENT_SECRET, RING_HMAC_KEY'],
    ['the stored settings are live ones', { stored: 'RING_CLIENT_ID=x' }, 'not for staging'],
    ['the stored key would be replaced', { settings: `${PLACE}TOKEN_ENCRYPTION_KEY_WRAPPED=new`, stored: 'APP_STAGE=staging\nTOKEN_ENCRYPTION_KEY_WRAPPED=old' }, 'TOKEN_ENCRYPTION_KEY_WRAPPED differs'],
    ['the server has another address', { stack: { ...MADE, parameters: { ...MADE.parameters, Host: 'old.example.com' } } }, 'HOST is not what'],
    ['an earlier try failed', { stack: { ...MADE, status: 'ROLLBACK_FAILED' } }, 'ROLLBACK_FAILED'],
  ] as [string, Partial<World>, string][])('refuses to deploy when %s', async (_, overrides, words) => {
    const { run, changes } = world(overrides);
    const { code, text } = await run('deploy');
    expect(code).toBe(1);
    expect(text).toContain(words);
    expect(changes()).toEqual([]);
  });

  it('refuses what the server would refuse', () => {
    const wrong = (text: string) =>
      checkSettings({ APP_STAGE: 'staging', ...parseEnv(text) }, 'example.com')
        .filter(({ state }) => state === 'wrong')
        .map(({ what }) => what);
    expect(wrong(COMPANY + SECRETS)).toEqual([]);
    expect(wrong('SES_FROM_EMAIL=hello@example.com')[0]).toContain('COMPANY_POSTAL_ADDRESS');
    expect(wrong(`${COMPANY}SES_FROM_EMAIL=hello@other.com`)[0]).toContain('EMAIL_DOMAIN');
    expect(wrong('SESSION_SECRET=short')[0]).toContain('32');
    expect(wrong(`RING_CLIENT_SECRET=${'x'.repeat(4000)}`)[0]).toContain('too long');
  });
});

describe('the staging deploy', () => {
  it('makes the server, stores the settings, releases and checks', async () => {
    const { run, calls, state, smoke } = world();
    const { code, text } = await run('deploy');
    expect(text).toContain(`Live: https://${HOST}`);
    expect(code).toBe(0);

    const create = calls.find(({ name }) => name === 'create-stack')!.input!;
    expect(create).toMatchObject({
      StackName: 'everkeep',
      TemplateBody: 'the template',
      StackPolicyBody: 'the policy',
      RetainExceptOnCreate: true,
    });
    expect(create.Parameters).toContainEqual({ ParameterKey: 'Mode', ParameterValue: 'staging' });
    expect(create.Parameters).toContainEqual({ ParameterKey: 'BudgetName', ParameterValue: 'Monthly' });

    const stored = parseEnv(state.stored!);
    expect(stored).toMatchObject({
      APP_STAGE: 'staging',
      RING_HMAC_KEY: 'ring-hmac-value',
      COMPANY_POSTAL_ADDRESS: '1 Main St #4, Dover, DE 19901',
      TOKEN_ENCRYPTION_KEY_WRAPPED: 'wrapped-key-value',
    });
    expect(stored.SESSION_SECRET!.length).toBeGreaterThanOrEqual(32);
    expect(stored).not.toHaveProperty('ALARM_EMAIL');
    const put = calls.find(({ name }) => name === 'put-parameter')!.input!;
    expect(put.Type).toBe('SecureString');
    expect(put).not.toHaveProperty('Overwrite');
    expect(smoke).toEqual([]); // a command of its own
  });

  it('publishes the PC and NAS programs only when they are switched on', async () => {
    const savers = (calls: { input?: Record<string, unknown> }[]) =>
      calls
        .map(({ input }) => (input?.Parameters as { commands?: string[] } | undefined)?.commands?.join('\n') ?? '')
        .filter((text) => text.includes('build-all.mjs'));
    const off = world();
    expect((await off.run('deploy')).code).toBe(0);
    expect(savers(off.calls)).toEqual([]);
    const no = world({ settings: `${PLACE + COMPANY + SECRETS}COMPANION_ENABLED=false\n` });
    expect((await no.run('deploy')).code).toBe(0);
    expect(savers(no.calls)).toEqual([]);

    const settings = `${PLACE + COMPANY + SECRETS}COMPANION_ENABLED=true\n`;
    const on = world({ settings });
    const { code, text } = await on.run('deploy');
    expect(code).toBe(0);
    expect(text.indexOf('Live: abc123')).toBeLessThan(text.indexOf('programs made'));
    expect(savers(on.calls)).toHaveLength(1);
    expect(savers(on.calls)[0]).toContain('COMPANION_PACKAGES_DIR=$dir');

    const full = await world({ settings, saversOk: false }).run('deploy');
    expect(full.code).toBe(1);
    expect(full.text).toContain('no room on the disk');
    expect(full.text).toContain('Stopped: The PC and NAS programs could not be published.');
  });

  it('never shows a secret, on screen or on a command line', async () => {
    const { run, calls, state } = world();
    const { text } = await run('run');
    const { SESSION_SECRET } = parseEnv(state.stored!);
    const open = text + JSON.stringify(calls.map(({ args }) => args)) +
      JSON.stringify(calls.filter(({ name }) => name === 'send-command'));
    for (const secret of ['-value', SESSION_SECRET!, 'alarms@example.com']) {
      expect(open).not.toContain(secret);
    }
  });

  it('stops for the steps only a person can do, then goes on', async () => {
    const { run, changes, state } = world({ github: false, delegated: false });
    const first = await run('deploy');
    expect(first.code).toBe(2);
    expect(first.text).toContain('/settings/keys/new');
    expect(first.text).toContain(KEY);
    expect(first.text).toContain(`NS  ${HOST} -> ns-2.awsdns.net`);
    expect(first.text).not.toContain('Live:');

    const stored = state.stored;
    Object.assign(state, { github: true, delegated: true });
    const second = await run('deploy');
    expect(second.code).toBe(0);
    expect(state.stored).toBe(stored); // the same key and session secret
    expect(changes()).toEqual(['send-command', 'send-command']);
  });

  it('adds keys later without the file repeating what is stored', async () => {
    const { run, state, calls, smoke } = world({ settings: PLACE });
    expect((await run('run')).code).toBe(0);
    expect(smoke).toEqual([]); // nothing to check without Ring
    const before = parseEnv(state.stored!);

    state.settings = SECRETS + COMPANY;
    state.database = true;
    expect((await run('run')).code).toBe(0);
    const after = parseEnv(state.stored!);
    expect(after.RING_CLIENT_ID).toBe('ring-id-value');
    expect(after.TOKEN_ENCRYPTION_KEY_WRAPPED).toBe(before.TOKEN_ENCRYPTION_KEY_WRAPPED);
    expect(after.SESSION_SECRET).toBe(before.SESSION_SECRET);
    expect(calls.find(({ name }) => name === 'put-parameter')!.input!.Overwrite).toBe(true);
    expect(smoke).toHaveLength(1);
  });

  it('makes no new key for a database that exists', async () => {
    const { run, changes } = world({ database: true });
    const { code, text } = await run('deploy');
    expect(code).toBe(1);
    expect(text).toContain('A new key could not read it');
    expect(changes()).not.toContain('generate-data-key-without-plaintext');
    expect(changes()).not.toContain('put-parameter');
  });

  it.each([
    ['the stack', { stackFails: true }, 'Server: no room'],
    ['storing the settings', { putFails: true }, 'AccessDenied'],
    ['the release', { releaseOk: false }, 'FAILED: No backup'],
    ['a check afterwards', { smokeOk: false }, 'a check failed'],
  ] as [string, Partial<World>, string][])('says why when it stops at %s', async (_, overrides, words) => {
    const { run, state } = world(overrides);
    const { code, text } = await run('run');
    expect(code).toBe(1);
    expect(text).toContain(words);
    expect(text).not.toContain('All checks passed');
    if (!overrides.stackFails) expect(state.server).toBe('stopped');
  });

  it('keeps the settings that somebody stored before the server existed', async () => {
    const { run, state } = world({ settings: PLACE, stored: `APP_STAGE=staging\n${COMPANY}${SECRETS}` });
    expect((await run('run')).code).toBe(0);
    expect(parseEnv(state.stored!)).toMatchObject({
      ...parseEnv(SECRETS),
      TOKEN_ENCRYPTION_KEY_WRAPPED: 'wrapped-key-value',
    });
  });
});

describe('turning the staging server on and off', () => {
  it('turns it on, and leaves the settings alone', async () => {
    const { run, state, changes } = world({ stack: MADE });
    const { code, text } = await run('up');
    expect(text).toContain(`The server is on: https://${HOST}`);
    expect(code).toBe(0);
    expect(state.server).toBe('running');
    expect(changes()).toEqual(['start-instances']);
  });

  // $4 a month: 85% of it is $3.40, and the fixed parts are $2.30. That leaves 50 hours.
  it.each([
    ['it ran 48 hours', { hoursRun: 48 }, true],
    ['it ran 49 hours', { hoursRun: 49 }, false],
    ['AWS shows $2.10 halfway', { spent: '2.10' }, true],
    ['AWS shows $2.30 halfway', { spent: '2.30' }, false],
    ['the costs are not known', { spent: undefined }, false],
  ] as [string, Partial<World>, boolean][])('looks at the costs first: %s', async (_, overrides, starts) => {
    for (const command of ['up', 'run'] as const) {
      const { run, state, changes } = world({ stack: MADE, ...overrides });
      const { code, text } = await run(command);
      expect(changes().includes('start-instances')).toBe(starts);
      expect(code).toBe(starts ? 0 : 1);
      if (!starts) expect(text).toMatch(/because of the costs|costs could not be read|Could not read the costs/);
      expect(state.server).toBe(starts && command === 'up' ? 'running' : 'stopped');
    }
  });

  it('makes no server that the month cannot pay for', async () => {
    const { run, changes } = world({ spent: '3.00' });
    expect((await run('run')).text).toContain('because of the costs');
    expect(changes()).toEqual([]);
  });

  it('saves the database before it turns the server off', async () => {
    const { run, state, calls, changes } = world({ stack: MADE, server: 'running' });
    const { code, text } = await run('down');
    expect(code).toBe(0);
    expect(text).toContain('The server is off, and its DNS record is gone.');
    expect(state.server).toBe('stopped');
    expect(changes()).toEqual(['send-command']);
    expect(JSON.stringify(calls.find(({ name }) => name === 'send-command')!.input)).toContain('everkeep-stop');
  });

  it('turns it off through AWS when the server does not do it', async () => {
    const { run, state, changes } = world({ stack: MADE, server: 'running', hangs: true });
    expect((await run('down')).code).toBe(0);
    expect(state.server).toBe('stopped');
    expect(changes()).toEqual(['send-command', 'stop-instances']);
  });

  it('never turns off a server that is always on', async () => {
    const launch = { ...MADE, parameters: { ...MADE.parameters, Mode: 'launch' } };
    for (const command of ['up', 'down', 'run', 'deploy', 'test'] as const) {
      const { run, state, changes } = world({ stack: launch, server: 'running' });
      expect((await run(command)).code).toBe(1);
      expect(state.server).toBe('running');
      expect(changes()).toEqual([]);
    }
  });

  it('releases, tests and turns it off again', async () => {
    const { run, state, smoke } = world({ stack: MADE });
    const { code, text } = await run('run');
    expect(text).toContain('All checks passed.');
    expect(code).toBe(0);
    expect(smoke).toEqual([`https://${HOST}`]);
    expect(state.server).toBe('stopped');
  });

  it.each(['start-instances', 'put-parameter', 'send-command', 'get-command-invocation', 'smoke'])(
    'turns it off after Ctrl+C during %s',
    async (interruptAt) => {
      const { run, state } = world({ stack: MADE, interruptAt });
      const { code, text } = await run('run');
      expect(code).toBe(1);
      expect(text).toContain('Stopped: you stopped it');
      expect(text).toContain('The server is off, and its DNS record is gone.');
      expect(state.server).toBe('stopped');
    },
  );

  it('turns it off after Ctrl+C while it is being made', async () => {
    const { run, state } = world({ interruptAt: 'create-stack' });
    expect((await run('run')).code).toBe(1);
    expect(state.server).toBe('stopped');
  });

  it('turns it off when nothing can be released', async () => {
    const { run, state } = world({ stack: MADE, server: 'running', settings: `${PLACE}RING_SECRET=x` });
    expect((await run('run')).code).toBe(1);
    expect(state.server).toBe('stopped');
  });

  it('says that the sign-in is too old, and still turns it off', async () => {
    const { run, state } = world({ stack: MADE, refused: true });
    const { code, text } = await run('run');
    expect(code).toBe(1);
    expect(text).toContain('Stopped: AWS did not let the command reach the server. Sign in again');
    expect(text).not.toContain('did not finish its own setup');
    expect(state.server).toBe('stopped');
  });

  it('tests only a server that is on', async () => {
    const off = world({ stack: MADE });
    expect((await off.run('test')).text).toContain('The server is off');
    expect(off.changes()).toEqual([]);
    const on = world({ stack: MADE, server: 'running' });
    expect((await on.run('test')).code).toBe(0);
    expect(on.smoke).toEqual([`https://${HOST}`]);
    expect(on.state.server).toBe('running');
  });

  it('says whether it is on and what the month costs, without the address', async () => {
    const { run, changes } = world({ stack: MADE, server: 'running', hoursRun: 10 });
    const { code, text } = await run('status');
    expect(code).toBe(0);
    expect(text).toContain('has been on');
    expect(text).toContain('about $2.52 of at most $3.40');
    expect(text).not.toContain(IP);
    expect(changes()).toEqual([]);
  });
});

describe('the settings text', () => {
  it('reads back as it was written', () => {
    const settings = {
      A: "O'Brien LLC",
      B: 'has $money and #4',
      C: 'back\\slash "quoted"',
      D: 'abc+/=',
      E: 'x',
    };
    expect({ ...parseEnv(formatSettings(settings)) }).toEqual(settings);
    expect(() => formatSettings({ A: "it's $5" })).toThrow(/^A cannot/);
    expect(() => formatSettings({ A: 'one\ntwo' })).toThrow(/^A has to be on one line/);
  });

  it('knows every name in the example file', async () => {
    const example = readFileSync(join(process.cwd(), 'deploy', 'staging.env.example'), 'utf8');
    const { text } = await world({ settings: example.replaceAll(/^(\w+)=$/gm, '$1=x') }).run('check');
    expect(text).not.toContain('Unknown names');
  });

  it('needs only the alarm address on top of the example file', async () => {
    const example = readFileSync(join(process.cwd(), 'deploy', 'staging.env.example'), 'utf8');
    const needed = async (settings: string) =>
      /Needed before a deploy\n([^]*?)\n\n/.exec((await world({ settings }).run('check')).text)?.[1];
    expect(await needed(example)).toBe('  - ALARM_EMAIL\n    Gets a message when a part fails');
    expect(await needed(example.replace('ALARM_EMAIL=', 'ALARM_EMAIL=alarm@example.com'))).toBeUndefined();
  });
});
