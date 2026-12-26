/**
 * Says what the staging server still needs, and puts it live. The check only reads.
 * Values of settings are never printed: they are named, not shown.
 */
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { type Env, loadCompanyDetails, loadEmailConfig } from '../config.js';

export const REGION = 'us-east-2';
const STACK = 'everkeep';
const PARAMETER = '/everkeep/settings';
const REPOSITORY = 'gothicscientist/everkeep';
const CONSOLE = `https://${REGION}.console.aws.amazon.com`;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** The size limit of a free parameter, in bytes. */
const PARAMETER_BYTES = 4096;

/** For the stack only. They do not go to the server's settings. */
const PLACE = ['HOST', 'EMAIL_DOMAIN', 'ALARM_EMAIL'] as const;
/** Made during the first deploy. */
const MADE = ['SESSION_SECRET', 'TOKEN_ENCRYPTION_KEY_WRAPPED'] as const;
const RING = ['RING_CLIENT_ID', 'RING_CLIENT_SECRET', 'RING_HMAC_KEY'] as const;
const GOOGLE = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] as const;
const COMPANY = [
  'COMPANY_LEGAL_NAME',
  'COMPANY_POSTAL_ADDRESS',
  'COMPANY_STATE',
  'COMPANY_SINCE_YEAR',
  'CONTACT_EMAIL_DOMAIN',
  'PAGES_EFFECTIVE_DATE',
] as const;
const OPTIONAL = [
  'APP_STAGE',
  'SES_FROM_EMAIL',
  'SES_FROM_NAME',
  'BILLING_TEST_ACCOUNT_IDS',
  'COMPANION_ENABLED',
] as const;
const KNOWN = new Set<string>([...PLACE, ...MADE, ...RING, ...GOOGLE, ...COMPANY, ...OPTIONAL]);

const DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

export class AwsError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * One AWS CLI call: service, operation and options. `input` goes in a private file, not on
 * the command line, where other programs could read it.
 */
export type Aws = (args: string[], input?: Record<string, unknown>) => Promise<unknown>;

export interface StagingDeps {
  aws: Aws;
  /** The local settings file. Undefined when there is none. */
  settings: string | undefined;
  settingsPath: string;
  template: string;
  templatePath: string;
  stackPolicy: string;
  /** Empty when the name does not exist. */
  nameServers(domain: string): Promise<string[]>;
  addresses(host: string): Promise<string[]>;
  /** Whether the page answers with 200. */
  answers(url: string): Promise<boolean>;
  /** The HTTP checks in deploy/smoke-test.mjs. True when all pass. */
  smokeTest(baseUrl: string, hmacKey: string): Promise<boolean>;
  say(line: string): void;
  sleep(ms: number): Promise<void>;
}

/** `missing` and `wrong` stop a deploy. `later` does not. */
type State = 'ok' | 'missing' | 'wrong' | 'later';
export interface Finding {
  state: State;
  what: string;
  todo?: string;
}

interface Stack {
  status: string;
  parameters: Map<string, string>;
  outputs: Map<string, string>;
}

export interface Preflight {
  findings: Finding[];
  ready: boolean;
  /** What the server's settings will be, without what is made during the deploy. */
  settings: Env;
  /** What they are now. */
  stored?: Env;
  place: { host: string; emailDomain: string; alarmEmail: string; zoneId: string };
  stack?: Stack;
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown');
const filled = (env: Env): Env =>
  Object.fromEntries(Object.entries(env).filter(([, value]) => value?.trim()));
const within = (name: string, domain: string) => name === domain || name.endsWith(`.${domain}`);

/** The settings as `env_file` of Docker Compose reads them. */
export function formatSettings(settings: Env): string {
  const lines = Object.entries(filled(settings)).map(([name, value = '']) => {
    if (/[\r\n]/.test(value)) throw new Error(`${name} has to be on one line`);
    if (/^[^\s'"$#\\]([^"$#\\]*[^\s"$#\\])?$/.test(value)) return `${name}=${value}`;
    if (value.includes("'")) throw new Error(`${name} cannot have a ' together with $, #, " or \\`);
    return `${name}='${value}'`;
  });
  return `${lines.join('\n')}\n`;
}

/** What the server itself would refuse, and what it can do without for now. */
export function checkSettings(settings: Env, emailDomain: string): Finding[] {
  const findings: Finding[] = [];
  const missing = (names: readonly string[]) => names.filter((name) => !settings[name]);
  const env: Env = { ...settings, NODE_ENV: 'production', AWS_REGION: REGION };
  try {
    loadEmailConfig(env);
  } catch (error) {
    findings.push({ state: 'wrong', what: reasonOf(error) });
  }
  if (settings.SESSION_SECRET && settings.SESSION_SECRET.length < 32) {
    findings.push({ state: 'wrong', what: 'SESSION_SECRET must be at least 32 characters' });
  }
  const sender = settings.SES_FROM_EMAIL?.split('@')[1]?.toLowerCase();
  if (sender && emailDomain && !within(sender, emailDomain)) {
    findings.push({ state: 'wrong', what: 'SES_FROM_EMAIL must be an address at EMAIL_DOMAIN' });
  }
  try {
    // Room for the two values that are made during the deploy.
    if (Buffer.byteLength(formatSettings(settings)) > PARAMETER_BYTES - 600) {
      findings.push({ state: 'wrong', what: 'The settings are too long for one parameter' });
    }
  } catch (error) {
    findings.push({ state: 'wrong', what: reasonOf(error) });
  }

  // The server does not start with an id that lacks its secret. Without the id it does.
  const keys = (names: readonly string[], what: string, page: string, meanwhile: string) => {
    const left = missing(names);
    if (left.length === 0) return;
    const half = Boolean(settings[names[0]!]);
    findings.push({
      state: half ? 'wrong' : 'later',
      what: `${what}: ${left.join(', ')}`,
      todo: half ? `${page}. Fill in all of them, or none.` : `${page}. ${meanwhile}`,
    });
  };
  keys(
    RING,
    'Ring keys',
    'https://developer.amazon.com/ring/console/apps',
    'Until then only the health check and the public pages work, and the alarm "Down" stays on.',
  );
  keys(
    GOOGLE,
    'Google Drive keys',
    'https://console.developers.google.com/auth/clients',
    'Until then Google Drive is not offered.',
  );
  const company = loadCompanyDetails(env).missing;
  if (company.length > 0) {
    findings.push({
      state: 'later',
      what: `Company details, empty or not usable: ${company.join(', ')}`,
      todo: 'Until then /privacy, /terms, /delete-data and /support are off. Ring and Google ask for them.',
    });
  }
  if (!settings.SES_FROM_EMAIL) {
    findings.push({
      state: 'later',
      what: 'Email sender: SES_FROM_EMAIL',
      todo: 'Any address at EMAIL_DOMAIN. Until then no email is sent.',
    });
  }
  return findings;
}

async function readStack(aws: Aws): Promise<Stack | undefined> {
  try {
    const { Stacks } = (await aws([
      'cloudformation',
      'describe-stacks',
      '--stack-name',
      STACK,
    ])) as {
      Stacks: {
        StackStatus: string;
        Parameters?: { ParameterKey: string; ParameterValue: string }[];
        Outputs?: { OutputKey: string; OutputValue: string }[];
      }[];
    };
    const [stack] = Stacks;
    if (!stack) return undefined;
    return {
      status: stack.StackStatus,
      parameters: new Map(stack.Parameters?.map((p) => [p.ParameterKey, p.ParameterValue])),
      outputs: new Map(stack.Outputs?.map((o) => [o.OutputKey, o.OutputValue])),
    };
  } catch (error) {
    if (error instanceof AwsError && /does not exist/.test(error.message)) return undefined;
    throw error;
  }
}

async function readStored(aws: Aws): Promise<Env | undefined> {
  try {
    const { Parameter } = (await aws([
      'ssm',
      'get-parameter',
      '--name',
      PARAMETER,
      '--with-decryption',
    ])) as { Parameter: { Value: string } };
    return parseEnv(Parameter.Value.replaceAll('\r', ''));
  } catch (error) {
    if (error instanceof AwsError && error.code === 'ParameterNotFound') return undefined;
    throw error;
  }
}

/** The Route 53 zone that can hold every record, if there is one. */
async function findZone(aws: Aws, names: string[]): Promise<{ id: string; name: string } | undefined> {
  const { HostedZones } = (await aws(['route53', 'list-hosted-zones'])) as {
    HostedZones: { Id: string; Name: string; Config?: { PrivateZone?: boolean } }[];
  };
  return HostedZones.filter(({ Config }) => !Config?.PrivateZone)
    .map(({ Id, Name }) => ({ id: Id.replace('/hostedzone/', ''), name: Name.replace(/\.$/, '') }))
    .filter(({ name }) => names.every((wanted) => within(wanted, name)))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

async function checkDomain(
  { aws, nameServers }: StagingDeps,
  host: string,
  emailDomain: string,
): Promise<{ finding: Finding; zoneId: string }> {
  // The registered domain is the first parent that has name servers.
  let found: { domain: string; servers: string[] } | undefined;
  for (let labels = host.split('.'); labels.length > 1 && !found; labels = labels.slice(1)) {
    const servers = await nameServers(labels.join('.'));
    if (servers.length > 0) found = { domain: labels.join('.'), servers };
  }
  if (!found) {
    return {
      zoneId: '',
      finding: {
        state: 'missing',
        what: `Domain: nobody has registered the domain of ${host} yet, or it is too new to be seen`,
        todo: 'Register it at https://dash.cloudflare.com/?to=/:account/domains/register',
      },
    };
  }
  const zone = await findZone(aws, [host, emailDomain]);
  if (!zone) {
    return {
      zoneId: '',
      finding: { state: 'ok', what: `Domain ${found.domain}. You add its DNS records by hand` },
    };
  }
  const { DelegationSet } = (await aws(['route53', 'get-hosted-zone', '--id', zone.id])) as {
    DelegationSet?: { NameServers: string[] };
  };
  const plain = (name: string) => name.toLowerCase().replace(/\.$/, '');
  const wanted = (DelegationSet?.NameServers ?? []).map(plain);
  const live = (await nameServers(zone.name)).map(plain);
  if (!live.some((server) => wanted.includes(server))) {
    return {
      zoneId: zone.id,
      finding: {
        state: 'missing',
        what: `Domain: ${zone.name} does not use its Route 53 zone yet`,
        todo: `Where you registered it, set the name servers to ${wanted.join(', ')}`,
      },
    };
  }
  return {
    zoneId: zone.id,
    finding: { state: 'ok', what: `Domain ${found.domain}. Its DNS records are made for you` },
  };
}

/** Only reads. */
export async function preflight(deps: StagingDeps): Promise<Preflight> {
  const { aws, settingsPath } = deps;
  const findings: Finding[] = [];
  const add = (state: State, what: string, todo?: string) =>
    findings.push({ state, what, ...(todo && { todo }) });

  const file = filled(parseEnv(deps.settings ?? ''));
  const unknown = Object.keys(file).filter((name) => !KNOWN.has(name));
  if (unknown.length > 0) add('wrong', `Unknown names in the settings file: ${unknown.join(', ')}`);

  let signedIn = false;
  try {
    await aws(['sts', 'get-caller-identity']);
    signedIn = true;
    add('ok', 'Signed in to AWS');
  } catch (error) {
    add('missing', `AWS sign-in: ${reasonOf(error)}`, 'Then the AWS parts are checked too.');
  }

  const read = async <T>(what: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (!signedIn) return undefined;
    try {
      return await work();
    } catch (error) {
      add('wrong', `Could not read ${what}: ${reasonOf(error)}`);
      return undefined;
    }
  };
  const stack = await read('the stack', () => readStack(aws));
  const stored = await read('the stored settings', () => readStored(aws));

  // A second run does not need the file for what AWS knows already.
  if (deps.settings === undefined && !stack) {
    add('missing', 'Settings file', `Copy deploy/staging.env.example to ${settingsPath}`);
  }
  const place = {
    host: (file.HOST ?? stack?.parameters.get('Host') ?? '').toLowerCase(),
    emailDomain: (file.EMAIL_DOMAIN ?? stack?.parameters.get('EmailDomain') ?? '').toLowerCase(),
    alarmEmail: file.ALARM_EMAIL ?? stack?.parameters.get('AlarmEmail') ?? '',
    zoneId: stack?.parameters.get('HostedZoneId') ?? '',
  };
  const usable = (name: string, value: string, pattern: RegExp, todo: string) => {
    if (!value) add('missing', name, todo);
    else if (!pattern.test(value)) add('wrong', `${name} is not usable`, todo);
    else return true;
    return false;
  };
  const hostOk = usable('HOST', place.host, DOMAIN, 'The server\'s address without https://, such as app.example.com');
  const emailOk = usable('EMAIL_DOMAIN', place.emailDomain, DOMAIN, 'The domain emails come from, such as example.com');
  usable('ALARM_EMAIL', place.alarmEmail, /^[^@\s]+@[^@\s]+$/, 'Gets a message when the server is down');

  if (hostOk && emailOk) {
    const domain = await read('the domain', () => checkDomain(deps, place.host, place.emailDomain));
    if (domain) {
      findings.push(domain.finding);
      if (!stack) place.zoneId = domain.zoneId;
    }
  }

  if (stack) {
    if (/^(CREATE|UPDATE)_COMPLETE$|^UPDATE_ROLLBACK_COMPLETE$/.test(stack.status)) {
      add('ok', 'The server exists');
    } else if (stack.status === 'CREATE_IN_PROGRESS') {
      add('ok', 'The server is being made');
    } else {
      add('wrong', `The stack is ${stack.status}`, `Look at ${CONSOLE}/cloudformation/home?region=${REGION}#/stacks`);
    }
    for (const [name, wanted, key] of [
      ['HOST', place.host, 'Host'],
      ['EMAIL_DOMAIN', place.emailDomain, 'EmailDomain'],
    ] as const) {
      if (wanted !== stack.parameters.get(key)) {
        add('wrong', `${name} is not what the server was made with`, 'Put the old value back, or update the stack by hand.');
      }
    }
  } else if (signedIn) {
    await read('the server template', () =>
      aws(['cloudformation', 'validate-template', '--template-body', `file://${deps.templatePath}`]),
    );
  }

  const settings: Env = {
    ...(stored && filled(stored)),
    ...Object.fromEntries(
      Object.entries(file).filter(([name]) => !(PLACE as readonly string[]).includes(name)),
    ),
  };
  if (stored && stored.APP_STAGE !== 'staging') {
    add('wrong', 'The stored settings are not for staging', 'This command is only for the staging server.');
  }
  if (file.APP_STAGE && file.APP_STAGE !== 'staging') {
    add('wrong', 'APP_STAGE must be staging', 'This command is only for the staging server.');
  }
  settings.APP_STAGE = 'staging';
  const key = stored?.TOKEN_ENCRYPTION_KEY_WRAPPED;
  if (key && settings.TOKEN_ENCRYPTION_KEY_WRAPPED !== key) {
    add('wrong', 'TOKEN_ENCRYPTION_KEY_WRAPPED differs from the stored one', 'Remove it from the settings file. With another key the database cannot be read.');
  }
  findings.push(...checkSettings(settings, place.emailDomain));

  const email = await read('the email limits', () => aws(['sesv2', 'get-account']));
  if (email && !(email as { ProductionAccessEnabled?: boolean }).ProductionAccessEnabled) {
    add('later', 'Email to everyone: Amazon still limits it to verified addresses', `${CONSOLE}/ses/home?region=${REGION}#/account, Request production access`);
  }

  if (stack && emailOk) {
    const identity = await read('the email domain', () =>
      aws(['sesv2', 'get-email-identity', '--email-identity', place.emailDomain]),
    );
    if (identity && !(identity as { VerifiedForSendingStatus?: boolean }).VerifiedForSendingStatus) {
      add('later', 'Email domain: Amazon has not seen its three CNAME records yet');
    }
  }

  const ready = !findings.some(({ state }) => state === 'missing' || state === 'wrong');
  return { findings, ready, settings, stored, place, stack };
}

export function describePreflight({ findings, ready }: Preflight): string {
  const block = (title: string, states: State[]) => {
    const some = findings.filter(({ state }) => states.includes(state));
    if (some.length === 0) return [];
    return [
      title,
      ...some.flatMap(({ what, todo }) => [`  - ${what}`, ...(todo ? [`    ${todo}`] : [])]),
      '',
    ];
  };
  return [
    ...block('Ready', ['ok']),
    ...block('Needed before a deploy', ['missing', 'wrong']),
    ...block('Can come later', ['later']),
    ready ? 'Nothing stops a deploy.' : 'Not ready to deploy.',
  ].join('\n');
}

/** Something only a person can do. Running the command again goes on from there. */
class StepsForYou extends Error {}

async function until<T>(
  deps: StagingDeps,
  { every, atMost, failure }: { every: number; atMost: number; failure: string },
  attempt: () => Promise<T | undefined>,
): Promise<T> {
  for (let waited = 0; ; waited += every) {
    const result = await attempt();
    if (result !== undefined) return result;
    if (waited >= atMost) throw new Error(failure);
    await deps.sleep(every);
  }
}

/** Runs shell lines on the server, as root. Nothing from a setting may be put in them. */
async function onServer(
  deps: StagingDeps,
  server: string,
  commands: string[],
  minutes: number,
): Promise<{ ok: boolean; output: string }> {
  const { Command } = (await deps.aws(['ssm', 'send-command'], {
    InstanceIds: [server],
    DocumentName: 'AWS-RunShellScript',
    Parameters: { commands, executionTimeout: [String(minutes * 60)] },
    TimeoutSeconds: 120,
  })) as { Command: { CommandId: string } };
  const failure = 'The server did not finish in time. Run the same command again.';
  return until(deps, { every: 5 * SECOND, atMost: (minutes + 3) * MINUTE, failure }, async () => {
    try {
      const result = (await deps.aws([
        'ssm',
        'get-command-invocation',
        '--command-id',
        Command.CommandId,
        '--instance-id',
        server,
      ])) as { Status: string; StandardOutputContent?: string };
      if (['Pending', 'InProgress', 'Delayed', 'Cancelling'].includes(result.Status)) return undefined;
      return { ok: result.Status === 'Success', output: (result.StandardOutputContent ?? '').trim() };
    } catch (error) {
      // Not known everywhere in the first moment.
      if (error instanceof AwsError && error.code === 'InvocationDoesNotExist') return undefined;
      throw error;
    }
  });
}

async function makeStack(deps: StagingDeps, { place, stack }: Preflight): Promise<Stack> {
  const { aws, say } = deps;
  if (!stack) {
    say('Making the server and what it needs. This takes about 5 minutes.');
    await aws(['cloudformation', 'create-stack'], {
      StackName: STACK,
      TemplateBody: deps.template,
      StackPolicyBody: deps.stackPolicy,
      Capabilities: ['CAPABILITY_IAM'],
      // Otherwise a failed first try leaves a paid server behind.
      RetainExceptOnCreate: true,
      Parameters: [
        { ParameterKey: 'Host', ParameterValue: place.host },
        { ParameterKey: 'EmailDomain', ParameterValue: place.emailDomain },
        { ParameterKey: 'AlarmEmail', ParameterValue: place.alarmEmail },
        { ParameterKey: 'HostedZoneId', ParameterValue: place.zoneId },
      ],
    });
  }
  const failure = 'The stack is not finished after 30 minutes. Run the same command again.';
  const made = await until(deps, { every: 15 * SECOND, atMost: 30 * MINUTE, failure }, async () => {
    const now = await readStack(aws);
    return now && !now.status.endsWith('_IN_PROGRESS') ? now : undefined;
  });
  if (made.status.endsWith('_COMPLETE') && made.status !== 'ROLLBACK_COMPLETE') return made;

  const { StackEvents } = (await aws([
    'cloudformation',
    'describe-stack-events',
    '--stack-name',
    STACK,
  ])) as {
    StackEvents: { ResourceStatus: string; LogicalResourceId: string; ResourceStatusReason?: string }[];
  };
  const first = StackEvents.findLast(({ ResourceStatus }) => ResourceStatus === 'CREATE_FAILED');
  throw new Error(
    `The stack is ${made.status}. ${first ? `${first.LogicalResourceId}: ${first.ResourceStatusReason ?? 'no reason given'}. ` : ''}` +
      `Check that nothing paid is left: ${CONSOLE}/cloudformation/home?region=${REGION}#/stacks and ${CONSOLE}/ec2/home?region=${REGION}#Instances:`,
  );
}

const partOf = async (aws: Aws, name: string): Promise<string> => {
  const { StackResourceDetail } = (await aws([
    'cloudformation',
    'describe-stack-resource',
    '--stack-name',
    STACK,
    '--logical-resource-id',
    name,
  ])) as { StackResourceDetail: { PhysicalResourceId: string } };
  return StackResourceDetail.PhysicalResourceId;
};

/** Stores the settings when they changed. Makes the two secrets the first time. */
async function storeSettings(
  { aws, say }: StagingDeps,
  { settings, stored }: Preflight,
  hasDatabase: boolean,
): Promise<Env> {
  const next = { ...settings };
  const made: string[] = [];
  if (!next.TOKEN_ENCRYPTION_KEY_WRAPPED) {
    if (hasDatabase) {
      throw new Error(
        'The server has a database, but TOKEN_ENCRYPTION_KEY_WRAPPED is not stored. Put back the value it was made with. A new key could not read it.',
      );
    }
    const { CiphertextBlob } = (await aws([
      'kms',
      'generate-data-key-without-plaintext',
      '--key-id',
      await partOf(aws, 'Key'),
      '--key-spec',
      'AES_256',
      '--encryption-context',
      'app=everkeep,purpose=token-encryption',
    ])) as { CiphertextBlob: string };
    next.TOKEN_ENCRYPTION_KEY_WRAPPED = CiphertextBlob;
    made.push('TOKEN_ENCRYPTION_KEY_WRAPPED');
  }
  if (!next.SESSION_SECRET) {
    next.SESSION_SECRET = randomBytes(48).toString('base64');
    made.push('SESSION_SECRET');
  }

  const value = formatSettings(next);
  if (stored && value === formatSettings(stored)) return next;
  // Without Overwrite, settings that somebody stored a moment ago are not lost.
  await aws(['ssm', 'put-parameter'], {
    Name: PARAMETER,
    Type: 'SecureString',
    Value: value,
    ...(stored && { Overwrite: true }),
  });
  say('Settings stored.');
  if (made.length > 0) {
    say(`Made ${made.join(' and ')}. Copy them to your password manager:`);
    say(`  ${CONSOLE}/systems-manager/parameters${PARAMETER}/description?region=${REGION}`);
  }
  return next;
}

/** Changes AWS resources and starts costs. Safe to run again: it goes on where it stopped. */
async function goLive(deps: StagingDeps, plan: Preflight): Promise<void> {
  const { aws, say } = deps;
  const { host, emailDomain, zoneId } = plan.place;
  const stack = await makeStack(deps, plan);
  const server = await partOf(aws, 'Server');

  say('Waiting for the server to finish its own setup.');
  await until(
    deps,
    { every: 10 * SECOND, atMost: 10 * MINUTE, failure: 'The server does not report to Systems Manager.' },
    async () => {
      const { InstanceInformationList } = (await aws([
        'ssm',
        'describe-instance-information',
        '--filters',
        `Key=InstanceIds,Values=${server}`,
      ])) as { InstanceInformationList: { PingStatus: string }[] };
      return InstanceInformationList[0]?.PingStatus === 'Online' || undefined;
    },
  );
  const { output } = await onServer(
    deps,
    server,
    [
      'cloud-init status --wait >/dev/null 2>&1',
      'test -x /usr/local/bin/everkeep-release && echo setup=done',
      'test -e /srv/everkeep/everkeep.db && echo database=yes',
      `HOME=/root GIT_SSH_COMMAND='ssh -o BatchMode=yes' git ls-remote git@github.com:${REPOSITORY}.git HEAD >/dev/null 2>&1 && echo github=yes`,
      'cat /root/.ssh/id_ed25519.pub',
    ],
    20,
  );
  const facts = output.split('\n').map((line) => line.trim());
  if (!facts.includes('setup=done')) {
    throw new Error('The server did not finish its own setup. See /var/log/cloud-init-output.log on it.');
  }

  const settings = await storeSettings(deps, plan, facts.includes('database=yes'));

  const steps: string[] = [];
  if (!facts.includes('github=yes')) {
    steps.push(
      [
        `Open https://github.com/${REPOSITORY}/settings/keys/new`,
        '  Title: everkeep-server. Leave "Allow write access" off. Key:',
        `  ${facts.find((line) => line.startsWith('ssh-ed25519 ')) ?? '(run: sudo cat /root/.ssh/id_ed25519.pub)'}`,
      ].join('\n'),
    );
  }
  const address = stack.outputs.get('IpAddress') ?? '';
  const pointsHere = async () => (await deps.addresses(host)).includes(address) || undefined;
  if (zoneId) {
    const failure = `${host} does not lead to the server yet. Run the same command again in 15 minutes.`;
    await until(deps, { every: 15 * SECOND, atMost: 5 * MINUTE, failure }, pointsHere);
  } else if (!(await pointsHere())) {
    const email = ['EmailDns1', 'EmailDns2', 'EmailDns3'].map(
      (name) => `  CNAME  ${stack.outputs.get(name) ?? name}`,
    );
    steps.push(
      [
        `Add these DNS records for ${host}. At Cloudflare, choose "DNS only" for each:`,
        `  A      ${host} -> ${address}`,
        ...email,
        `  TXT    _dmarc.${emailDomain} -> v=DMARC1; p=none`,
      ].join('\n'),
    );
  }
  if (steps.length > 0) throw new StepsForYou(steps.join('\n\n'));

  say('Releasing the newest main. The first time takes a few minutes.');
  // AWS keeps only the start of a long output, and the reason is at the end.
  const release = await onServer(
    deps,
    server,
    [
      'log=$(mktemp)',
      'sudo everkeep-release >"$log" 2>&1',
      'code=$?',
      'tail -n 15 "$log"',
      'rm -f "$log"',
      'exit $code',
    ],
    45,
  );
  say(release.output);
  if (!release.ok) throw new Error('The release failed. The reason is above.');

  const baseUrl = `https://${host}`;
  await until(
    deps,
    { every: 10 * SECOND, atMost: 3 * MINUTE, failure: `${baseUrl}/healthz does not answer.` },
    async () => (await deps.answers(`${baseUrl}/healthz`)) || undefined,
  );
  if (settings.RING_CLIENT_ID && !(await deps.smokeTest(baseUrl, settings.RING_HMAC_KEY ?? ''))) {
    throw new Error('The server runs, but a check failed. See above.');
  }
  const pagesMissing = loadCompanyDetails({ ...settings, NODE_ENV: 'production' }).missing;
  if (pagesMissing.length === 0 && !(await deps.answers(`${baseUrl}/privacy`))) {
    throw new Error('The server runs, but /privacy does not answer.');
  }
  say(`\nLive: ${baseUrl}`);
  say('Confirm the AWS alarm email if you have not yet.');
}

/** The exit code: 0 done, 1 not ready or failed, 2 when a step only a person can do is left. */
export async function runStaging(deps: StagingDeps, deploy: boolean): Promise<number> {
  const plan = await preflight(deps);
  deps.say(describePreflight(plan));
  if (!deploy) {
    if (plan.ready) deps.say('To deploy: npm run staging:deploy. That starts costs on AWS.');
    return plan.ready ? 0 : 1;
  }
  if (!plan.ready) return 1;
  deps.say('');
  try {
    await goLive(deps, plan);
    return 0;
  } catch (error) {
    if (error instanceof StepsForYou) {
      deps.say(`\nNow you:\n\n${error.message}\n\nThen run the same command again.`);
      return 2;
    }
    deps.say(`\nStopped: ${reasonOf(error)}`);
    return 1;
  }
}
