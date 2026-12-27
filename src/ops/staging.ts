/**
 * The staging server: says what it still needs, turns it on, releases, tests and turns it
 * off. It is off until it is needed, because it has to fit in a budget of a few dollars.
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
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** In USD, on or off, for a month: the key, the DNS zone and a disk of 10 GB. */
const FIXED_COST = 1 + 0.5 + 10 * 0.08;
/** In USD, while it runs: the server and its public address. */
const HOUR_COST = 0.0168 + 0.005;
/** What the server may cost in a month. Never more than 85% of the budget, see `BudgetStop`. */
const MOST = 3.4;
const BUDGET_SHARE = 0.85;
/** The guard in the template stops the server after this. */
export const LONGEST_MINUTES = 130;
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
  'EVERKEEP_CLOUD_ENABLED',
  'CLOUD_S3_BUCKET',
  'CLOUD_KMS_KEY_ID',
  'CLOUD_MONTHLY_GB_PER_CAMERA',
  'CLOUD_WARN_PERCENT',
  'CLOUD_DAYS_AFTER_PLAN',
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
  now(): number;
  /** Ctrl+C. */
  interrupted?: AbortSignal;
}

export const COMMANDS = ['check', 'status', 'up', 'deploy', 'test', 'down', 'run'] as const;
export type Command = (typeof COMMANDS)[number];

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
  place: { host: string; emailDomain: string; alarmEmail: string };
  budgetName: string;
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

const NOT_STAGING = 'The server is the one that is always on. These commands are only for staging.';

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
    'Until then only the health check and the public pages work, and only part of the checks run.',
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

/** Its own DNS zone is made with the server, and the parent domain has to point to that. */
async function checkDomain({ nameServers }: StagingDeps, host: string): Promise<Finding> {
  // Not the host itself: "there is nothing" would be remembered for up to half an hour.
  for (let labels = host.split('.').slice(1); labels.length > 1; labels = labels.slice(1)) {
    const domain = labels.join('.');
    if ((await nameServers(domain)).length > 0) return { state: 'ok', what: `Domain ${domain}` };
  }
  return {
    state: 'missing',
    what: `Domain: nobody has registered the domain of ${host} yet, or it is too new to be seen`,
    todo: 'Register it at https://dash.cloudflare.com/?to=/:account/domains/register',
  };
}

interface Server {
  id: string;
  state: string;
  /** When it was last turned on. */
  since: number;
  address?: string;
}

async function readServer(aws: Aws): Promise<Server> {
  const id = await partOf(aws, 'Server');
  const { Reservations } = (await aws(['ec2', 'describe-instances', '--instance-ids', id])) as {
    Reservations: { Instances: { State: { Name: string }; LaunchTime: string; PublicIpAddress?: string }[] }[];
  };
  const found = Reservations[0]?.Instances[0];
  if (!found) throw new Error('The server is gone, but its stack still exists.');
  return {
    id,
    state: found.State.Name,
    since: Date.parse(found.LaunchTime),
    address: found.PublicIpAddress,
  };
}

/** The address that the DNS record gives. Asks AWS: other places remember old answers. */
async function readRecord(aws: Aws, host: string): Promise<string | undefined> {
  const zone = await partOf(aws, 'Zone');
  const { ResourceRecordSets } = (await aws([
    'route53',
    'list-resource-record-sets',
    '--hosted-zone-id',
    zone,
  ])) as { ResourceRecordSets: { Name: string; Type: string; ResourceRecords?: { Value: string }[] }[] };
  return ResourceRecordSets.find(({ Name, Type }) => Name === `${host}.` && Type === 'A')
    ?.ResourceRecords?.[0]?.Value;
}

interface Costs {
  budgetName: string;
  /** What this month will cost if the server stays off from now on. */
  month: number;
  most: number;
  hoursLeft: number;
}

/**
 * AWS counts costs some hours late, so this also counts the hours itself: a server that runs
 * reports to CloudWatch every 5 minutes.
 */
async function readCosts({ aws, now }: StagingDeps, server?: Server): Promise<Costs> {
  const { Account } = (await aws(['sts', 'get-caller-identity'])) as { Account: string };
  const { Budgets = [] } = (await aws(['budgets', 'describe-budgets', '--account-id', Account])) as {
    Budgets?: {
      BudgetName: string;
      BudgetType: string;
      TimeUnit: string;
      BudgetLimit?: { Amount: string; Unit: string };
      CalculatedSpend?: { ActualSpend?: { Amount: string } };
    }[];
  };
  const [budget] = Budgets.filter(
    ({ BudgetType, TimeUnit, BudgetLimit }) =>
      BudgetType === 'COST' && TimeUnit === 'MONTHLY' && BudgetLimit?.Unit === 'USD',
  ).sort((a, b) => Number(a.BudgetLimit?.Amount) - Number(b.BudgetLimit?.Amount));
  const limit = Number(budget?.BudgetLimit?.Amount);
  const seen = Number(budget?.CalculatedSpend?.ActualSpend?.Amount);
  if (!budget || !Number.isFinite(limit) || !Number.isFinite(seen)) {
    throw new Error('there is no monthly budget in USD that shows what was spent');
  }

  // AWS bills by UTC months.
  const today = new Date(now());
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth());
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1);
  let ran = 0;
  if (server) {
    const parts: number[] = [];
    // One answer holds 1440 values: 5 days.
    for (let from = start; from < now(); from += 5 * DAY) parts.push(from);
    const counts = await Promise.all(
      parts.map(async (from) => {
        const { Datapoints } = (await aws([
          ...['cloudwatch', 'get-metric-statistics', '--namespace', 'AWS/EC2'],
          ...['--metric-name', 'CPUUtilization', '--dimensions', `Name=InstanceId,Value=${server.id}`],
          ...['--start-time', new Date(from).toISOString()],
          ...['--end-time', new Date(Math.min(from + 5 * DAY, now())).toISOString()],
          ...['--period', '300', '--statistics', 'SampleCount'],
        ])) as { Datapoints: unknown[] };
        return Datapoints.length;
      }),
    );
    ran = counts.reduce((sum, count) => sum + count, 0) * 5 * MINUTE;
    if (server.state === 'running') ran = Math.max(ran, now() - Math.max(server.since, start));
  }
  const counted = FIXED_COST + (ran / HOUR) * HOUR_COST;
  const billed = seen + (FIXED_COST * (end - now())) / (end - start);
  const month = Math.max(counted, billed);
  const most = Math.min(MOST, BUDGET_SHARE * limit);
  return {
    budgetName: budget.BudgetName,
    month,
    most,
    hoursLeft: Math.max(0, (most - month) / HOUR_COST),
  };
}

const describeCosts = ({ month, most, hoursLeft }: Costs) =>
  `This month: about $${month.toFixed(2)} of at most $${most.toFixed(2)}, with the server off from now on. ` +
  `Enough for ${Math.floor(hoursLeft)} more hours`;

/** Before the server is turned on. Counts the longest it could run. */
async function checkCosts(deps: StagingDeps, server?: Server): Promise<void> {
  let costs: Costs;
  try {
    costs = await readCosts(deps, server);
  } catch (error) {
    throw new Error(`The server stays off, because the costs could not be read: ${reasonOf(error)}`, { cause: error });
  }
  if (costs.hoursLeft * 60 < LONGEST_MINUTES) {
    throw new Error(`The server stays off, because of the costs. ${describeCosts(costs)}.`);
  }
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
  };
  const usable = (name: string, value: string, pattern: RegExp, todo: string) => {
    if (!value) add('missing', name, todo);
    else if (!pattern.test(value)) add('wrong', `${name} is not usable`, todo);
    else return true;
    return false;
  };
  const hostOk = usable('HOST', place.host, DOMAIN, 'The server\'s address without https://, such as app.example.com');
  const emailOk = usable('EMAIL_DOMAIN', place.emailDomain, DOMAIN, 'The domain emails come from, such as example.com');
  usable('ALARM_EMAIL', place.alarmEmail, /^[^@\s]+@[^@\s]+$/, 'Gets a message when a part fails');

  if (hostOk && emailOk) {
    if (!within(place.emailDomain, place.host)) {
      add('wrong', 'EMAIL_DOMAIN must be HOST or end with it', 'Its DNS records are made in the zone of HOST.');
    }
    const domain = await read('the domain', () => checkDomain(deps, place.host));
    if (domain) findings.push(domain);
  }

  if (stack && stack.parameters.get('Mode') !== 'staging') add('wrong', NOT_STAGING);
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

  const costs = await read('the costs', async () =>
    readCosts(deps, stack?.status.endsWith('_COMPLETE') ? await readServer(aws) : undefined),
  );
  if (costs) add('ok', describeCosts(costs));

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
  return { findings, ready, settings, stored, place, budgetName: costs?.budgetName ?? '', stack };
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
      ])) as { Status: string; StatusDetails?: string; StandardOutputContent?: string };
      if (['Pending', 'InProgress', 'Delayed', 'Cancelling'].includes(result.Status)) return undefined;
      // Seen when the sign-in was 21 hours old, although every other call still worked.
      if (result.StatusDetails === 'AccessDenied') {
        throw new Error('AWS did not let the command reach the server. Sign in again with "aws login --profile everkeep"');
      }
      return { ok: result.Status === 'Success', output: (result.StandardOutputContent ?? '').trim() };
    } catch (error) {
      // Not known everywhere in the first moment.
      if (error instanceof AwsError && error.code === 'InvocationDoesNotExist') return undefined;
      throw error;
    }
  });
}

async function finishedStack(deps: StagingDeps): Promise<Stack> {
  const failure = 'The stack is not finished after 30 minutes. Run the same command again.';
  return until(deps, { every: 15 * SECOND, atMost: 30 * MINUTE, failure }, async () => {
    const now = await readStack(deps.aws);
    return now && !now.status.endsWith('_IN_PROGRESS') ? now : undefined;
  });
}

/** AWS refuses a policy that names a part the stack does not have. Staging has a zone, not a fixed address. */
export const stagingPolicy = (policy: string) =>
  policy.replace('LogicalResourceId/Address', 'LogicalResourceId/Zone');

async function makeStack(deps: StagingDeps, { place, budgetName, stack }: Preflight): Promise<Stack> {
  const { aws, say } = deps;
  if (!stack) {
    await checkCosts(deps);
    say('Making the server and what it needs. This takes about 5 minutes.');
    await aws(['cloudformation', 'create-stack'], {
      StackName: STACK,
      TemplateBody: deps.template,
      StackPolicyBody: stagingPolicy(deps.stackPolicy),
      Capabilities: ['CAPABILITY_IAM'],
      // Otherwise a failed first try leaves a paid server behind.
      RetainExceptOnCreate: true,
      Parameters: [
        { ParameterKey: 'Host', ParameterValue: place.host },
        { ParameterKey: 'EmailDomain', ParameterValue: place.emailDomain },
        { ParameterKey: 'AlarmEmail', ParameterValue: place.alarmEmail },
        { ParameterKey: 'Mode', ParameterValue: 'staging' },
        { ParameterKey: 'BudgetName', ParameterValue: budgetName },
      ],
    });
  }
  const made = await finishedStack(deps);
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
    say(`Made ${made.join(' and ')}. They are only stored there.`);
  }
  return next;
}

/** Of the stack that staging has. The other commands never touch a server that is always on. */
async function stagingStack(aws: Aws): Promise<Stack | undefined> {
  const stack = await readStack(aws);
  if (stack && stack.parameters.get('Mode') !== 'staging') throw new Error(NOT_STAGING);
  return stack;
}

const hostOf = (stack: Stack) => stack.parameters.get('Host') ?? '';

/** Waits until the server takes commands. */
const takesCommands = (deps: StagingDeps, { id, since }: Server, minutes: number) =>
  until(
    deps,
    { every: 10 * SECOND, atMost: minutes * MINUTE, failure: 'The server does not report to Systems Manager.' },
    async () => {
      const { InstanceInformationList } = (await deps.aws([
        'ssm',
        'describe-instance-information',
        '--filters',
        `Key=InstanceIds,Values=${id}`,
      ])) as { InstanceInformationList: { PingStatus: string; LastPingDateTime: string }[] };
      const [seen] = InstanceInformationList;
      // Right after a start, "Online" can still be from the time before.
      return (seen?.PingStatus === 'Online' && Date.parse(seen.LastPingDateTime) >= since) || undefined;
    },
  );

/** Turns the server on, and waits until it takes commands and its DNS record is right. */
async function turnOn(deps: StagingDeps, stack: Stack): Promise<Server> {
  const { aws, say } = deps;
  const inState = (wanted: string, minutes: number) =>
    until(
      deps,
      { every: 5 * SECOND, atMost: minutes * MINUTE, failure: `The server is still not ${wanted}.` },
      async () => {
        const server = await readServer(aws);
        return server.state === wanted ? server : undefined;
      },
    );

  let server = await readServer(aws);
  if (server.state === 'stopping') server = await inState('stopped', 10);
  if (server.state === 'stopped') {
    await checkCosts(deps, server);
    say('Turning the server on. It turns itself off after 20 minutes without use, or after 2 hours.');
    await aws(['ec2', 'start-instances', '--instance-ids', server.id]);
  }
  server = await inState('running', 5);

  say('Waiting for the server.');
  await takesCommands(deps, server, 10);
  await until(
    deps,
    { every: 10 * SECOND, atMost: 8 * MINUTE, failure: 'The DNS record is not set. See the log group everkeep-guard.' },
    async () => (await readRecord(aws, hostOf(stack))) === server.address || undefined,
  );
  return server;
}

/** Saves, stops, and makes sure of it: in the end the server is off and has no DNS record. */
async function turnOff(deps: StagingDeps): Promise<void> {
  const { aws, say } = deps;
  let stack = await stagingStack(aws);
  if (stack?.status.endsWith('_IN_PROGRESS')) stack = await finishedStack(deps);
  if (!stack || stack.status === 'ROLLBACK_COMPLETE') {
    say('There is no server.');
    return;
  }
  const isOff = async () => ((await readServer(aws)).state === 'stopped' ? true : undefined);
  const server = await readServer(aws);
  if (server.state === 'running' || server.state === 'pending') {
    say('Turning the server off. It saves the database first.');
    try {
      await takesCommands(deps, server, 3);
      // The first setup never runs again, so it has to end. The stop runs on its own, because
      // the server cannot report a command that turns it off.
      const { ok } = await onServer(
        deps,
        server.id,
        [
          'timeout 600 cloud-init status --wait >/dev/null 2>&1',
          'systemd-run --collect /usr/local/bin/everkeep-stop "somebody asked for it"',
        ],
        11,
      );
      if (!ok) throw new Error('it did not start to stop');
      const failure = 'it takes too long';
      await until(deps, { every: 10 * SECOND, atMost: 6 * MINUTE, failure }, async () =>
        (await readServer(aws)).state === 'running' ? undefined : true,
      );
    } catch (error) {
      say(`The server does not turn itself off (${reasonOf(error)}). AWS does it now.`);
      await aws(['ec2', 'stop-instances', '--instance-ids', server.id]);
    }
  }
  const page = `${CONSOLE}/ec2/home?region=${REGION}#Instances:`;
  await until(
    deps,
    { every: 10 * SECOND, atMost: 10 * MINUTE, failure: `THE SERVER IS STILL NOT OFF. Stop it at ${page}` },
    isOff,
  );
  await until(
    deps,
    { every: 10 * SECOND, atMost: 6 * MINUTE, failure: 'The server is off, but its DNS record is still there. See the log group everkeep-guard.' },
    async () => ((await readRecord(aws, hostOf(stack))) === undefined ? true : undefined),
  );
  say('The server is off, and its DNS record is gone.');
}

/**
 * Makes the PC and NAS programs from the commit that is live, and releases it again with their
 * folder. They are made in the server's own image, so nothing is uploaded and they always match.
 */
async function publishSavers(deps: StagingDeps, server: string): Promise<void> {
  const { say } = deps;
  say('Making the PC and NAS programs.');
  const result = await onServer(
    deps,
    server,
    [
      'log=$(mktemp)',
      '(',
      'set -e',
      'export HOME=/root',
      '. /etc/everkeep/server.env',
      'commit=$(git -C /opt/everkeep rev-parse HEAD)',
      'all=/srv/saver-packages dir=/srv/saver-packages/$commit',
      'if [ ! -f $dir/manifest.json ]; then',
      '  rm -rf $dir',
      '  install -d -m 755 $all',
      '  install -d -m 755 -o 1000 -g 1000 $dir',
      '  docker run --rm -v /opt/everkeep/companion:/app/companion:ro -v $dir:/out everkeep:$commit' +
        ' node companion/build-all.mjs --server "$PUBLIC_BASE_URL" --out /out',
      'fi',
      'if [ "${COMPANION_PACKAGES_DIR:-}" != $dir ]; then',
      "  sed -i '/^COMPANION_PACKAGES_DIR=/d' /etc/everkeep/server.env",
      '  echo "COMPANION_PACKAGES_DIR=$dir" >>/etc/everkeep/server.env',
      // The release before this one just made a backup.
      '  SKIP_BACKUP=1 /usr/local/bin/everkeep-release $commit',
      'fi',
      // The disk is small. The commit that is live needs only its own folder.
      'find "$all" -regextype posix-extended -mindepth 1 -maxdepth 1 -type d ' +
        '-regex ".*/[0-9a-f]{40}" ! -name "$commit" -exec rm -rf -- {} +',
      ') >"$log" 2>&1',
      'code=$?',
      'tail -n 15 "$log"',
      'rm -f "$log"',
      'exit $code',
    ],
    30,
  );
  say(result.output);
  if (!result.ok) throw new Error('The PC and NAS programs could not be published. The reason is above.');
}

/** Changes AWS resources and starts costs. Safe to run again: it goes on where it stopped. */
async function release(deps: StagingDeps, plan: Preflight): Promise<void> {
  const { say } = deps;
  const { host } = plan.place;
  const stack = await makeStack(deps, plan);
  const { id, address } = await turnOn(deps, stack);

  const { output } = await onServer(
    deps,
    id,
    [
      'cloud-init status --wait >/dev/null 2>&1',
      'test -x /usr/local/bin/everkeep-release && echo setup=done',
      'test -e /srv/everkeep/everkeep.db && echo database=yes',
      `export HOME=/root GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -o BatchMode=yes'`,
      `for from in https://github.com/${REPOSITORY}.git git@github.com:${REPOSITORY}.git; do`,
      '  if git ls-remote $from HEAD >/dev/null 2>&1; then echo github=yes; break; fi',
      'done',
      'cat /root/.ssh/id_ed25519.pub',
    ],
    20,
  );
  const facts = output.split('\n').map((line) => line.trim());
  if (!facts.includes('setup=done')) {
    throw new Error('The server did not finish its own setup. See /var/log/cloud-init-output.log on it.');
  }

  await storeSettings(deps, plan, facts.includes('database=yes'));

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
  const plain = (name: string) => name.toLowerCase().replace(/\.$/, '');
  const wanted = (stack.outputs.get('NameServers') ?? '').split(' ').map(plain);
  const live = (await deps.nameServers(host)).map(plain);
  if (!live.some((server) => wanted.includes(server))) {
    steps.push(
      [
        `Add these DNS records for ${host}, where the DNS of its parent domain is:`,
        ...wanted.map((server) => `  NS  ${host} -> ${server}`),
        'If they are there already, wait: it can take half an hour until everybody sees them.',
      ].join('\n'),
    );
  }
  if (steps.length > 0) throw new StepsForYou(steps.join('\n\n'));
  await until(
    deps,
    {
      every: 15 * SECOND,
      atMost: 16 * MINUTE,
      failure: `${host} does not lead to the server yet. Run the same command again in 15 minutes.`,
    },
    async () => (await deps.addresses(host)).includes(address ?? '') || undefined,
  );

  say('Releasing the newest main. The first time takes a few minutes.');
  // AWS keeps only the start of a long output, and the reason is at the end.
  const result = await onServer(
    deps,
    id,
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
  say(result.output);
  if (!result.ok) throw new Error('The release failed. The reason is above.');
  if (plan.settings.COMPANION_ENABLED === 'true') await publishSavers(deps, id);

  await until(
    deps,
    { every: 10 * SECOND, atMost: 3 * MINUTE, failure: `https://${host}/healthz does not answer.` },
    async () => (await deps.answers(`https://${host}/healthz`)) || undefined,
  );
  say(`Live: https://${host}`);
}

/** The checks from outside, as a visitor and as Ring. */
async function test(deps: StagingDeps, settings: Env): Promise<void> {
  const { aws, say } = deps;
  const stack = await stagingStack(aws);
  const server = stack && (await readServer(aws));
  if (!stack || server?.state !== 'running') {
    throw new Error('The server is off. Turn it on first: npm run staging up');
  }
  // A test counts as use.
  await onServer(deps, server.id, ['touch /run/everkeep-used'], 1);
  const baseUrl = `https://${hostOf(stack)}`;
  if (!(await deps.answers(`${baseUrl}/healthz`))) throw new Error(`${baseUrl}/healthz does not answer.`);
  if (settings.RING_CLIENT_ID) {
    if (!(await deps.smokeTest(baseUrl, settings.RING_HMAC_KEY ?? ''))) {
      throw new Error('The server runs, but a check failed. See above.');
    }
  } else {
    say('Without the Ring keys only the health check and the public pages are tested.');
  }
  const pagesMissing = loadCompanyDetails({ ...settings, NODE_ENV: 'production' }).missing;
  if (pagesMissing.length === 0 && !(await deps.answers(`${baseUrl}/privacy`))) {
    throw new Error('The server runs, but /privacy does not answer.');
  }
  say('All checks passed.');
}

async function describeStatus(deps: StagingDeps): Promise<string> {
  const { aws, now } = deps;
  const stack = await stagingStack(aws);
  if (!stack) return 'There is no server yet. To make it: npm run staging run';
  if (!stack.status.endsWith('_COMPLETE')) return `The stack is ${stack.status}.`;
  const server = await readServer(aws);
  const record = await readRecord(aws, hostOf(stack));
  const minutes = Math.round((now() - server.since) / MINUTE);
  return [
    server.state === 'running' ? `The server has been on for ${minutes} minutes.` : `The server is ${server.state}.`,
    record === undefined
      ? 'It has no DNS record.'
      : `Its DNS record is ${record === server.address ? 'right' : 'WRONG'}: https://${hostOf(stack)}`,
    `${describeCosts(await readCosts(deps, server))}.`,
  ].join('\n');
}

/**
 * After Ctrl+C every step fails, except those that turn the server off. A question to AWS that
 * is under way ends first: it may be the one that turns the server on.
 */
function interruptible(deps: StagingDeps): StagingDeps {
  const { interrupted: signal } = deps;
  if (!signal) return deps;
  const reason = () => new Error('you stopped it');
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(reason()), { once: true });
  });
  stopped.catch(() => {});
  const orStop = async <T>(work: () => Promise<T>): Promise<T> => {
    if (signal.aborted) throw reason();
    return Promise.race([work(), stopped]);
  };
  return {
    ...deps,
    aws: async (args, input) => {
      if (signal.aborted) throw reason();
      const answer = await deps.aws(args, input);
      if (signal.aborted) throw reason();
      return answer;
    },
    nameServers: (domain) => orStop(() => deps.nameServers(domain)),
    addresses: (host) => orStop(() => deps.addresses(host)),
    answers: (url) => orStop(() => deps.answers(url)),
    smokeTest: (baseUrl, hmacKey) => orStop(() => deps.smokeTest(baseUrl, hmacKey)),
    sleep: (ms) => orStop(() => deps.sleep(ms)),
  };
}

/** Does the work and says why it stopped. The exit code: see `runStaging`. */
async function attempt(deps: StagingDeps, work: () => Promise<void>): Promise<number> {
  try {
    await work();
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

/** The exit code: 0 done, 1 not ready or failed, 2 when a step only a person can do is left. */
export async function runStaging(always: StagingDeps, command: Command): Promise<number> {
  const deps = interruptible(always);
  const { say } = deps;
  if (command === 'status') return attempt(deps, async () => say(await describeStatus(deps)));
  if (command === 'down') return attempt(always, () => turnOff(always));
  if (command === 'up') {
    return attempt(deps, async () => {
      const stack = await stagingStack(deps.aws);
      if (!stack) throw new Error('there is no server yet. To make it: npm run staging run');
      await turnOn(deps, stack);
      say(`The server is on: https://${hostOf(stack)}`);
    });
  }

  const plan = await preflight(deps);
  if (command !== 'test' || !plan.ready) say(describePreflight(plan));
  if (command === 'check') {
    if (plan.ready) say('To release, test and turn it off again: npm run staging run');
    return plan.ready ? 0 : 1;
  }
  if (!plan.ready && command !== 'run') return 1;
  always.say('');
  if (command === 'test') return attempt(deps, () => test(deps, plan.settings));
  if (command === 'deploy') {
    const code = await attempt(deps, () => release(deps, plan));
    say('The server may still be on. It turns itself off, or: npm run staging down');
    return code;
  }
  // Also when nothing can be released: the server may be on from before.
  const code = await attempt(deps, async () => {
    if (!plan.ready) throw new Error('see what is needed above');
    await release(deps, plan);
    await test(deps, plan.settings);
  });
  say('');
  return Math.max(code, await attempt(always, () => turnOff(always)));
}
