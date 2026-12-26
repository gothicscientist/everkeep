import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  AwsError,
  checkSettings,
  formatSettings,
  runStaging,
  type StagingDeps,
} from '../src/ops/staging.js';

const IP = '203.0.113.7';
const KEY = 'ssh-ed25519 AAAAC3Nza everkeep-server';
const PLACE = `HOST=app.example.com
EMAIL_DOMAIN=example.com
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
SES_FROM_EMAIL=hello@example.com
`;

/** Calls that change something or start costs. All others may be made by a check. */
const CHANGES = ['create-stack', 'put-parameter', 'send-command', 'generate-data-key-without-plaintext'];

interface World {
  settings: string | undefined;
  signedIn: boolean;
  stack?: { status: string; parameters: Record<string, string> };
  stackFails?: boolean;
  stored?: string;
  zone: boolean;
  zoneServers: string[];
  registered: boolean;
  dns: string[];
  database: boolean;
  github: boolean;
  releaseOk: boolean;
  smokeOk: boolean;
  putFails?: boolean;
}

/** A stand-in for AWS, DNS and the server. */
function world(overrides: Partial<World> = {}) {
  const state: World = {
    settings: PLACE + COMPANY + SECRETS,
    signedIn: true,
    zone: false,
    zoneServers: ['ns-1.awsdns.com'],
    registered: true,
    dns: [IP],
    database: false,
    github: true,
    releaseOk: true,
    smokeOk: true,
    ...overrides,
  };
  const calls: { name: string; args: string[]; input?: Record<string, unknown> }[] = [];
  const said: string[] = [];
  const smoke: string[] = [];
  let output: { Status: string; StandardOutputContent: string } | undefined;

  const answer = (name: string, args: string[], input: Record<string, unknown> = {}): unknown => {
    switch (name) {
      case 'get-caller-identity':
        if (!state.signedIn) throw new AwsError('ExpiredToken', 'the sign-in has ended');
        return {};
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
                { OutputKey: 'IpAddress', OutputValue: IP },
                ...[1, 2, 3].map((n) => ({
                  OutputKey: `EmailDns${n}`,
                  OutputValue: `k${n}._domainkey.example.com -> k${n}.dkim.amazonses.com`,
                })),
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
      case 'list-hosted-zones':
        return {
          HostedZones: state.zone
            ? [
                { Id: '/hostedzone/ZPRIVATE', Name: 'example.com.', Config: { PrivateZone: true } },
                { Id: '/hostedzone/Z1', Name: 'example.com.', Config: { PrivateZone: false } },
              ]
            : [{ Id: '/hostedzone/Z2', Name: 'other-example.com.' }],
        };
      case 'get-hosted-zone':
        return { DelegationSet: { NameServers: state.zoneServers } };
      case 'generate-data-key-without-plaintext':
        return { CiphertextBlob: 'wrapped-key-value' };
      case 'describe-instance-information':
        return { InstanceInformationList: [{ PingStatus: 'Online' }] };
      case 'send-command': {
        const { commands } = input.Parameters as { commands: string[] };
        const isRelease = commands.some((line) => line.includes('sudo everkeep-release'));
        output = isRelease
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
        return output;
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
      return answer(name, args, input);
    },
    settings: state.settings,
    settingsPath: '/home/me/.everkeep/staging.env',
    template: 'the template',
    templatePath: '/repo/deploy/cloudformation.yaml',
    stackPolicy: 'the policy',
    nameServers: async (domain) =>
      state.registered && ['example.com', 'geteverkeep.app'].includes(domain) ? ['NS-1.awsdns.com.'] : [],
    addresses: async () => state.dns,
    answers: async () => true,
    smokeTest: async (baseUrl) => {
      smoke.push(baseUrl);
      return state.smokeOk;
    },
    say: (line) => said.push(line),
    sleep: async () => {},
  };
  const run = async (deploy: boolean) => {
    said.length = 0;
    calls.length = 0;
    deps.settings = state.settings;
    const code = await runStaging(deps, deploy);
    return { code, text: said.join('\n') };
  };
  const changes = () => calls.map(({ name }) => name).filter((name) => CHANGES.includes(name));
  return { state, calls, smoke, run, changes };
}

describe('the staging check', () => {
  it('names everything that is missing, and changes nothing', async () => {
    const { run, changes } = world({ settings: undefined });
    const { code, text } = await run(false);
    expect(code).toBe(1);
    for (const name of ['Settings file', 'HOST', 'EMAIL_DOMAIN', 'ALARM_EMAIL', 'RING_HMAC_KEY', 'GOOGLE_CLIENT_ID', 'COMPANY_STATE', 'SES_FROM_EMAIL']) {
      expect(text).toContain(name);
    }
    expect(text).toContain('Not ready to deploy.');
    expect(changes()).toEqual([]);
  });

  it('is ready with only a place, because keys can come later', async () => {
    const { run, changes } = world({ settings: PLACE });
    const { code, text } = await run(false);
    expect(code).toBe(0);
    expect(text).toContain('Nothing stops a deploy.');
    expect(text).toContain('Ring keys: RING_CLIENT_ID, RING_CLIENT_SECRET, RING_HMAC_KEY');
    expect(changes()).toEqual([]);
  });

  it.each([
    ['nobody owns the domain', { registered: false }, 'nobody has registered'],
    ['the zone is not in use', { zone: true, zoneServers: ['ns-9.awsdns.com'] }, 'ns-9.awsdns.com'],
    ['the sign-in has ended', { signedIn: false }, 'the sign-in has ended'],
    ['a name is misspelled', { settings: `${PLACE}RING_SECRET=x` }, 'RING_SECRET'],
    ['only half of the Ring keys are there', { settings: `${PLACE}RING_CLIENT_ID=x` }, 'RING_CLIENT_SECRET, RING_HMAC_KEY'],
    ['the stored settings are live ones', { stored: 'RING_CLIENT_ID=x' }, 'not for staging'],
    ['the stored key would be replaced', { settings: `${PLACE}TOKEN_ENCRYPTION_KEY_WRAPPED=new`, stored: 'APP_STAGE=staging\nTOKEN_ENCRYPTION_KEY_WRAPPED=old' }, 'TOKEN_ENCRYPTION_KEY_WRAPPED differs'],
    ['the server has another address', { stack: { status: 'CREATE_COMPLETE', parameters: { Host: 'old.example.com', EmailDomain: 'example.com' } } }, 'HOST is not what'],
    ['an earlier try failed', { stack: { status: 'ROLLBACK_FAILED', parameters: { Host: 'app.example.com', EmailDomain: 'example.com' } } }, 'ROLLBACK_FAILED'],
  ] as [string, Partial<World>, string][])('refuses to deploy when %s', async (_, overrides, words) => {
    const { run, changes } = world(overrides);
    const { code, text } = await run(true);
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
    const { run, calls, state, smoke } = world({ zone: true });
    const { code, text } = await run(true);
    expect(text).toContain('Live: https://app.example.com');
    expect(code).toBe(0);

    const create = calls.find(({ name }) => name === 'create-stack')!.input!;
    expect(create).toMatchObject({
      StackName: 'everkeep',
      TemplateBody: 'the template',
      StackPolicyBody: 'the policy',
      RetainExceptOnCreate: true,
    });
    expect(create.Parameters).toContainEqual({ ParameterKey: 'HostedZoneId', ParameterValue: 'Z1' });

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
    expect(smoke).toEqual(['https://app.example.com']);
  });

  it('never shows a secret, on screen or on a command line', async () => {
    const { run, calls, state } = world();
    const { text } = await run(true);
    const { SESSION_SECRET } = parseEnv(state.stored!);
    const open = text + JSON.stringify(calls.map(({ args }) => args)) +
      JSON.stringify(calls.filter(({ name }) => name === 'send-command'));
    for (const secret of ['-value', SESSION_SECRET!, 'alarms@example.com']) {
      expect(open).not.toContain(secret);
    }
  });

  it('stops for the steps only a person can do, then goes on', async () => {
    const { run, changes, state } = world({ github: false, dns: [] });
    const first = await run(true);
    expect(first.code).toBe(2);
    expect(first.text).toContain('/settings/keys/new');
    expect(first.text).toContain(KEY);
    expect(first.text).toContain(`A      app.example.com -> ${IP}`);
    expect(first.text).toContain('CNAME  k3._domainkey.example.com -> k3.dkim.amazonses.com');
    expect(first.text).toContain('_dmarc.example.com -> v=DMARC1; p=none');
    expect(first.text).not.toContain('Live:');

    const stored = state.stored;
    Object.assign(state, { github: true, dns: [IP] });
    const second = await run(true);
    expect(second.code).toBe(0);
    expect(state.stored).toBe(stored); // the same key and session secret
    expect(changes()).toEqual(['send-command', 'send-command']);
  });

  it('adds keys later without the file repeating what is stored', async () => {
    const { run, state, calls, smoke } = world({ settings: PLACE });
    expect((await run(true)).code).toBe(0);
    expect(smoke).toEqual([]); // nothing to check without Ring
    const before = parseEnv(state.stored!);

    state.settings = SECRETS + COMPANY;
    state.database = true;
    expect((await run(true)).code).toBe(0);
    const after = parseEnv(state.stored!);
    expect(after.RING_CLIENT_ID).toBe('ring-id-value');
    expect(after.TOKEN_ENCRYPTION_KEY_WRAPPED).toBe(before.TOKEN_ENCRYPTION_KEY_WRAPPED);
    expect(after.SESSION_SECRET).toBe(before.SESSION_SECRET);
    expect(calls.find(({ name }) => name === 'put-parameter')!.input!.Overwrite).toBe(true);
    expect(smoke).toHaveLength(1);
  });

  it('makes no new key for a database that exists', async () => {
    const { run, changes } = world({ database: true });
    const { code, text } = await run(true);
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
    const { run } = world(overrides);
    const { code, text } = await run(true);
    expect(code).toBe(1);
    expect(text).toContain(words);
    expect(text).not.toContain('Live: https');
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
    const { text } = await world({ settings: example.replaceAll(/^(\w+)=$/gm, '$1=x') }).run(false);
    expect(text).not.toContain('Unknown names');
  });

  it('needs only the alarm address on top of the example file', async () => {
    const example = readFileSync(join(process.cwd(), 'deploy', 'staging.env.example'), 'utf8');
    const needed = async (settings: string) =>
      /Needed before a deploy\n([^]*?)\n\n/.exec((await world({ settings }).run(false)).text)?.[1];
    expect(await needed(example)).toBe('  - ALARM_EMAIL\n    Gets a message when the server is down');
    expect(await needed(example.replace('ALARM_EMAIL=', 'ALARM_EMAIL=alarm@example.com'))).toBeUndefined();
  });
});
