import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse, type ScalarTag } from 'yaml';
import { LONGEST_MINUTES, stagingPolicy } from '../src/ops/staging.js';

type Mode = 'launch' | 'staging';
interface Part {
  Type: string;
  Condition?: string;
  DeletionPolicy?: string;
  Properties: Record<string, unknown>;
}

const HOST = 'staging.example.com';
const NONE = Symbol('left out');

/** The template as AWS sees it: only the functions that this template uses. */
function evaluate(mode: Mode, given: Record<string, string> = {}) {
  const tag = (name: string, collection?: 'seq' | 'map') => ({
    tag: `!${name}`,
    ...(collection && { collection }),
    resolve: (value: unknown) => ({
      [name]: typeof value === 'string' ? value : (value as { toJSON(): unknown }).toJSON(),
    }),
  });
  const template = parse(readFileSync(join(process.cwd(), 'deploy', 'cloudformation.yaml'), 'utf8'), {
    customTags: [
      ...['Ref', 'Sub', 'GetAtt', 'Condition'].map((name) => tag(name)),
      ...['Equals', 'Not', 'And', 'Or', 'If', 'Join', 'Sub', 'GetAtt'].map((name) => tag(name, 'seq')),
    ] as unknown as ScalarTag[],
  }) as {
    Parameters: Record<string, { Default?: string }>;
    Conditions: Record<string, unknown>;
    Resources: Record<string, Part>;
    Outputs: Record<string, Part>;
  };
  const values = new Map<string, unknown>([
    ...Object.entries(template.Parameters).map(([name, { Default }]) => [name, Default] as const),
    ...Object.entries({ Mode: mode, Host: HOST, ...given }),
    ['AWS::Region', 'us-east-2'],
  ]);
  const condition = (name: string) => solve(template.Conditions[name]) === true;
  function solve(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(solve).filter((item) => item !== NONE);
    if (typeof node !== 'object' || node === null) return node;
    const entries = Object.entries(node);
    const [name, value] = entries[0] ?? [];
    if (entries.length === 1) {
      const list = value as unknown[];
      if (name === 'Condition' && typeof value === 'string') return condition(value);
      if (name === 'Equals') return solve(list[0]) === solve(list[1]);
      if (name === 'Not') return solve(list[0]) !== true;
      if (name === 'And') return list.every((item) => solve(item) === true);
      if (name === 'Or') return list.some((item) => solve(item) === true);
      if (name === 'If') return solve(list[condition(String(list[0])) ? 1 : 2]);
      if (name === 'Ref') {
        if (value === 'AWS::NoValue') return NONE;
        return values.has(String(value)) ? values.get(String(value)) : `<${String(value)}>`;
      }
      if (name === 'GetAtt') return `<${String(value)}>`;
      if (name === 'Sub' && typeof value === 'string') {
        return value.replace(/\$\{(!?)([\w:.]+)([^}]*)\}/g, (_, bash: string, inner: string, rest: string) =>
          bash ? `\${${inner}${rest}}` : String(values.get(inner) ?? `<${inner}>`),
        );
      }
    }
    return Object.fromEntries(
      entries.map(([key, item]) => [key, solve(item)] as const).filter(([, item]) => item !== NONE),
    );
  }
  const parts = (all: Record<string, Part>) =>
    Object.fromEntries(
      Object.entries(all)
        .filter(([, part]) => !part.Condition || condition(part.Condition))
        .map(([name, part]) => [name, solve(part) as Part]),
    );
  return { resources: parts(template.Resources), outputs: parts(template.Outputs) };
}

const typesIn = (mode: Mode, given?: Record<string, string>) =>
  Object.values(evaluate(mode, given).resources).map(({ Type }) => Type);
const setupOf = (mode: Mode) =>
  (evaluate(mode).resources.Server!.Properties.UserData as { 'Fn::Base64': string })['Fn::Base64'];
const diskOf = (mode: Mode) =>
  (evaluate(mode).resources.Server!.Properties.BlockDeviceMappings as { Ebs: { VolumeSize: number } }[])[0]!.Ebs;

describe('the stack policy', () => {
  // AWS refuses to make a stack when its policy names a part that the stack does not have.
  it.each(['launch', 'staging'] as const)('protects what cannot be made again, and only parts that %s has', (mode) => {
    const launch = readFileSync(join(process.cwd(), 'deploy', 'stack-policy.json'), 'utf8');
    const { Statement } = JSON.parse(mode === 'staging' ? stagingPolicy(launch) : launch) as {
      Statement: { Effect: string; Resource: string | string[] }[];
    };
    const names = [Statement.find(({ Effect }) => Effect === 'Deny')!.Resource]
      .flat()
      .map((name) => name.replace('LogicalResourceId/', ''));
    expect(names.sort()).toEqual(['Server', 'Key', 'Backups', mode === 'staging' ? 'Zone' : 'Address'].sort());
    const { resources } = evaluate(mode);
    for (const name of names) expect(resources).toHaveProperty(name);
  });
});

describe('the server that is always on', () => {
  it('has a fixed address, its alarms and nothing that turns it off', () => {
    const { resources, outputs } = evaluate('launch', { HostedZoneId: 'Z1' });
    for (const name of ['Address', 'AddressOfServer', 'HostRecord', 'Uptime', 'Down', 'NoBackup']) {
      expect(resources).toHaveProperty(name);
    }
    for (const name of ['Zone', 'Guard', 'GuardOften', 'GuardFailed', 'BudgetStop', 'ServerMayAskGuard']) {
      expect(resources).not.toHaveProperty(name);
    }
    expect(resources.HostRecord!.Properties).toMatchObject({ HostedZoneId: 'Z1', ResourceRecords: ['<Address.PublicIp>'] });
    expect(resources.Dkim1!.Properties.HostedZoneId).toBe('Z1');
    expect(diskOf('launch').VolumeSize).toBe(20);
    expect(outputs).toHaveProperty('IpAddress');
    expect(outputs).not.toHaveProperty('NameServers');
  });

  it('is what the template makes when nobody says otherwise', () => {
    const source = readFileSync(join(process.cwd(), 'deploy', 'cloudformation.yaml'), 'utf8');
    expect(source).toMatch(/\n {2}Mode:\n {4}Type: String\n {4}Default: launch\n/);
  });

  it('never gets a budget stop, also with a budget', () => {
    expect(typesIn('launch', { BudgetName: 'Monthly' })).not.toContain('AWS::Budgets::BudgetsAction');
    expect(typesIn('launch')).not.toContain('AWS::Route53::RecordSet');
  });

  it('skips the staging part of the setup', () => {
    expect(setupOf('launch').match(/if \[ "launch" = staging \]; then/g)).toHaveLength(2);
    expect(setupOf('staging').match(/if \[ "staging" = staging \]; then/g)).toHaveLength(2);
  });
});

describe('the staging server', () => {
  it('has nothing that costs money while it is off, except the disk, the key and the zone', () => {
    const { resources, outputs } = evaluate('staging');
    for (const name of ['Address', 'AddressOfServer', 'HostRecord', 'Uptime', 'EveryMinute', 'Down', 'NoBackup']) {
      expect(resources).not.toHaveProperty(name);
    }
    expect(diskOf('staging')).toMatchObject({ VolumeSize: 10, VolumeType: 'gp3' });
    const types = typesIn('staging');
    for (const type of ['AWS::EC2::EIP', 'AWS::EC2::NatGateway', 'AWS::ElasticLoadBalancingV2::LoadBalancer', 'AWS::EC2::Volume']) {
      expect(types).not.toContain(type);
    }
    expect(types.filter((type) => type === 'AWS::KMS::Key')).toHaveLength(1);
    // Ten alarms are free.
    expect(types.filter((type) => type === 'AWS::CloudWatch::Alarm').length).toBeLessThanOrEqual(10);
    expect(resources.Zone!.Properties.Name).toBe(HOST);
    expect(resources.Dkim1!.Properties.HostedZoneId).toBe('<Zone>');
    expect(outputs).toHaveProperty('NameServers');
    expect(outputs).not.toHaveProperty('IpAddress');
  });

  it('is stopped, never terminated', () => {
    const { resources } = evaluate('staging', { BudgetName: 'Monthly' });
    expect(resources.Server!.DeletionPolicy).toBe('Retain');
    expect(resources.Server!.Properties).toMatchObject({
      InstanceInitiatedShutdownBehavior: 'stop',
      DisableApiTermination: true,
    });
    expect(JSON.stringify(resources)).not.toContain('ec2:Terminate');
    expect(resources.BudgetStop!.Properties).toMatchObject({
      BudgetName: 'Monthly',
      NotificationType: 'ACTUAL',
      ApprovalModel: 'AUTOMATIC',
      ActionThreshold: { Type: 'PERCENTAGE', Value: 85 },
      Definition: { SsmActionDefinition: { Subtype: 'STOP_EC2_INSTANCES', InstanceIds: ['<Server>'] } },
    });
  });

  it('works without a budget', () => {
    expect(evaluate('staging').resources).not.toHaveProperty('BudgetStop');
  });

  it('lets the server ask the guard, but not change DNS or stop servers itself', () => {
    const { resources } = evaluate('staging');
    const rights = JSON.stringify([resources.Role, resources.ServerMayAskGuard]);
    expect(rights).toContain('lambda:InvokeFunction');
    expect(rights).not.toMatch(/route53:|ec2:/);
  });

  it('has a limit on the server and a later one outside of it', () => {
    const inside = Number(/OnBootSec=(\d+)min\nAccuracySec=5s\n\[Install\]/.exec(setupOf('staging'))?.[1]);
    const { Properties } = evaluate('staging').resources.Guard!;
    const outside = Number((Properties.Environment as { Variables: Record<string, string> }).Variables.LONGEST_MINUTES);
    expect(inside).toBe(120);
    expect(outside).toBeGreaterThan(inside);
    expect(outside).toBe(LONGEST_MINUTES); // what the command counts before it starts the server
  });

  it('starts its limits before anything in the setup can fail', () => {
    const setup = setupOf('staging');
    const limits = setup.indexOf('systemctl enable --now everkeep-idle.timer everkeep-longest.timer');
    expect(limits).toBeGreaterThan(0);
    expect(limits).toBeLessThan(setup.indexOf('apt-get update'));
  });

  it('does not let security updates make a run longer', () => {
    const setup = setupOf('staging');
    expect(setup).toContain('for unit in unattended-upgrades apt-daily-upgrade; do');
    expect(setup).toContain('TimeoutStopSec=60');
    // The replaced text has to be there.
    expect(setup).toContain('Automatic-Reboot "true"');
    expect(setup).toContain(`sed -i 's/Automatic-Reboot "true"/Automatic-Reboot "false"/'`);
  });
});

const IP = '203.0.113.7';

/** The guard as AWS runs it, with a stand-in for the server and its DNS zone. */
function guard(state: string, { minutes = 10, record }: { minutes?: number; record?: string } = {}) {
  const { Properties } = evaluate('staging').resources.Guard!;
  const steps: string[] = [];
  const zone = new Map<string, unknown>([
    ['SOA', { Name: `${HOST}.`, Type: 'SOA', TTL: 900, ResourceRecords: [{ Value: 'ns. mail. 1 7200 900 1209600 86400' }] }],
  ]);
  if (record) zone.set('A', { Name: `${HOST}.`, Type: 'A', TTL: 60, ResourceRecords: [{ Value: record }] });
  const world = { dnsFails: false };

  class Call {
    constructor(readonly input: Record<string, unknown>) {}
  }
  class DescribeInstancesCommand extends Call {}
  class StopInstancesCommand extends Call {}
  class ListResourceRecordSetsCommand extends Call {}
  class ChangeResourceRecordSetsCommand extends Call {}
  const send = async (call: Call): Promise<unknown> => {
    if (call instanceof DescribeInstancesCommand) {
      const address = state === 'running' ? { PublicIpAddress: IP } : {};
      const LaunchTime = new Date(Date.now() - minutes * 60_000);
      return { Reservations: [{ Instances: [{ State: { Name: state }, LaunchTime, ...address }] }] };
    }
    if (call instanceof StopInstancesCommand) {
      steps.push(`stop ${String(call.input.InstanceIds)}`);
      return {};
    }
    if (world.dnsFails) throw new Error('no DNS');
    if (call instanceof ListResourceRecordSetsCommand) return { ResourceRecordSets: [...zone.values()] };
    const { Changes } = call.input.ChangeBatch as {
      Changes: { Action: string; ResourceRecordSet: { Type: string } }[];
    };
    for (const { Action, ResourceRecordSet } of Changes) {
      steps.push(`${Action} ${ResourceRecordSet.Type}`);
      if (Action === 'DELETE') zone.delete(ResourceRecordSet.Type);
      else zone.set(ResourceRecordSet.Type, { ...ResourceRecordSet, Name: `${HOST}.` });
    }
    return {};
  };
  class Client {
    send = send;
  }
  const exports: { handler?: (event: unknown) => Promise<void> } = {};
  runInNewContext((Properties.Code as { ZipFile: string }).ZipFile, {
    exports,
    require: () => ({
      EC2Client: Client,
      Route53Client: Client,
      DescribeInstancesCommand,
      StopInstancesCommand,
      ListResourceRecordSetsCommand,
      ChangeResourceRecordSetsCommand,
    }),
    process: { env: { SERVER: 'i-1', ZONE: 'Z1', HOST, LONGEST_MINUTES: '130' } },
    console: { log: () => {} },
  });
  return { run: (event: unknown = {}) => exports.handler!(event), steps, zone, world };
}

const news = (state: string) => ({ detail: { state } });

describe('the guard of the staging server', () => {
  it('sets the DNS record once, and lets nobody remember for long that there was none', async () => {
    const { run, steps, zone } = guard('running');
    await run(news('running'));
    await run();
    expect(steps).toEqual(['UPSERT A', 'UPSERT SOA']);
    expect(zone.get('A')).toMatchObject({ TTL: 60, ResourceRecords: [{ Value: IP }] });
    expect(zone.get('SOA')).toMatchObject({ TTL: 60, ResourceRecords: [{ Value: 'ns. mail. 1 7200 900 1209600 60' }] });
  });

  it('corrects the address of an earlier run', async () => {
    const { run, zone } = guard('running', { record: '198.51.100.9' });
    await run();
    expect(zone.get('A')).toMatchObject({ ResourceRecords: [{ Value: IP }] });
  });

  it.each(['stopping', 'stopped', 'terminated'])('removes the DNS record of a server that is %s', async (state) => {
    const { run, steps } = guard(state, { record: IP });
    await run();
    expect(steps).toEqual(['DELETE A']);
  });

  it('believes the news of a stop when the list is late, and the list when old news is', async () => {
    const early = guard('running', { record: IP });
    await early.run(news('stopping'));
    expect(early.steps).toEqual(['DELETE A']);
    const late = guard('stopped');
    await late.run(news('running'));
    expect(late.steps).toEqual([]);
  });

  it('stops a server that runs for too long, after the DNS record is gone', async () => {
    const early = guard('running', { record: IP, minutes: 129 });
    await early.run();
    expect(early.steps).toEqual([]);
    const { run, steps } = guard('running', { record: IP, minutes: 130 });
    await run();
    expect(steps).toEqual(['DELETE A', 'stop i-1']);
  });

  it('stops the server when it is asked to', async () => {
    const { run, steps } = guard('running', { record: IP });
    await run({ stop: true });
    expect(steps).toEqual(['DELETE A', 'stop i-1']);
  });

  it('stops the server also when DNS fails, and then counts as failed', async () => {
    const { run, steps, world } = guard('running', { record: IP, minutes: 200 });
    world.dnsFails = true;
    await expect(run()).rejects.toThrow('no DNS');
    expect(steps).toEqual(['stop i-1']);
  });
});

/** The scripts as they are on the server, in a folder of their own. */
describe.runIf(process.platform === 'linux')('the scripts that turn the staging server off', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'everkeep-stop-'));
    for (const folder of ['bin', 'etc/everkeep', 'run', 'srv/everkeep', 'proc', 'opt/everkeep/deploy']) {
      mkdirSync(join(root, folder), { recursive: true });
    }
    for (const name of ['everkeep-stop', 'everkeep-idle']) {
      const text = new RegExp(`cat >/usr/local/bin/${name} <<'EOF'\n([^]*?)\nEOF\n`).exec(setupOf('staging'))?.[1];
      if (!text) throw new Error(`the setup does not make ${name}`);
      script(name, text.replaceAll(/(?<![\w.])\/(etc|run|srv|proc|opt)\//g, `${root}/$1/`));
    }
    for (const name of ['docker', 'aws', 'shutdown']) script(name, `#!/bin/bash\necho "${name} $*" >>${root}/calls`);
    script('pgrep', '#!/bin/bash\nexit 1');
    writeFileSync(join(root, 'etc/everkeep/limits'), 'IDLE_MINUTES=20\n');
    writeFileSync(join(root, 'opt/everkeep/deploy/.env'), '');
    upFor(60);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const script = (name: string, text: string) => {
    writeFileSync(join(root, 'bin', name), `${text}\n`);
    chmodSync(join(root, 'bin', name), 0o755);
  };
  const upFor = (minutes: number) => writeFileSync(join(root, 'proc/uptime'), `${minutes * 60}.25 1.00\n`);
  const touched = (file: string, minutesAgo: number) => {
    writeFileSync(join(root, file), '');
    const time = Date.now() / 1000 - minutesAgo * 60;
    utimesSync(join(root, file), time, time);
  };
  const run = (...command: string[]) => {
    execFileSync(join(root, 'bin', command[0]!), command.slice(1), {
      env: { PATH: `${join(root, 'bin')}:${process.env.PATH}` },
    });
    const calls = join(root, 'calls');
    return existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  };

  it('saves, stops the app, tells the guard, then turns off', () => {
    const calls = run('everkeep-stop', 'a test');
    expect(calls).toEqual([
      'docker compose exec -T app node dist/ops/db.js backup',
      'docker compose stop',
      expect.stringMatching(/^aws lambda invoke .*--function-name everkeep-guard .*--payload \{"stop":true\}/),
      'shutdown -h now',
    ]);
  });

  it('turns off when the app was never released, or when nothing works', () => {
    rmSync(join(root, 'opt/everkeep/deploy/.env'));
    expect(run('everkeep-stop', 'a test').map((call) => call.split(' ')[0])).toEqual(['aws', 'shutdown']);
    writeFileSync(join(root, 'opt/everkeep/deploy/.env'), '');
    for (const name of ['docker', 'aws']) script(name, '#!/bin/bash\nexit 1');
    expect(run('everkeep-stop', 'a test').at(-1)).toBe('shutdown -h now');
  });

  it('turns off after 20 minutes without use', () => {
    touched('srv/everkeep/last-use', 19);
    expect(run('everkeep-idle')).toEqual([]);
    touched('srv/everkeep/last-use', 21);
    expect(run('everkeep-idle').at(-1)).toBe('shutdown -h now');
  });

  it('counts a start, a command and a release as use, but not a time in the future', () => {
    touched('srv/everkeep/last-use', 500);
    upFor(19);
    expect(run('everkeep-idle')).toEqual([]);
    upFor(60);
    touched('run/everkeep-used', 1);
    expect(run('everkeep-idle')).toEqual([]);
    touched('run/everkeep-used', 30);
    script('pgrep', '#!/bin/bash\nexit 0');
    expect(run('everkeep-idle')).toEqual([]);
    script('pgrep', '#!/bin/bash\nexit 1');
    touched('run/everkeep-used', 30);
    touched('srv/everkeep/last-use', -500);
    expect(run('everkeep-idle').at(-1)).toBe('shutdown -h now');
  });
});
