import { readFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';

const read = (...path: string[]) => readFileSync(join(process.cwd(), ...path), 'utf8');
const template = read('deploy', 'cloudformation.yaml');

describe('the AWS Region', () => {
  it('is the same in the template, the guide and the checks', () => {
    expect(template).toContain('Assert: !Equals [!Ref AWS::Region, us-east-2]');
    const pinned = [
      read('deploy', 'README.md'),
      read('deploy', 'test', 'release.test.sh'),
      read('.github', 'workflows', 'ci.yml'),
    ].flatMap((text) => text.match(/\b(?:us|eu|ap|ca|sa)-[a-z]+-\d\b/g) ?? []);
    expect(new Set(pinned)).toEqual(new Set(['us-east-2']));
  });
});

/** The check as AWS runs it: the code is taken out of the template. */
function uptimeCheck(url: string, waited: number[] = []): () => Promise<void> {
  const code = /^( +)ZipFile: \|\n((?:\1 {2}.*\n|\n)+)/m.exec(template)?.[2];
  if (!code) throw new Error('the template has no inline code');
  const exports: { handler?: () => Promise<void> } = {};
  const signal = {
    timeout: (ms: number) => {
      waited.push(ms);
      return AbortSignal.timeout(300);
    },
  };
  runInNewContext(code, { exports, fetch, AbortSignal: signal, process: { env: { URL: url } } });
  if (!exports.handler) throw new Error('the code has no handler');
  return exports.handler;
}

describe('the uptime check', () => {
  let server: Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
  });

  async function serve(listener: RequestListener): Promise<string> {
    const started = createServer(listener);
    server = started;
    await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(started.address() as AddressInfo).port}/readyz`;
  }

  it('passes when the server is ready, with a new connection each time', async () => {
    const seen: (string | undefined)[] = [];
    const check = uptimeCheck(
      await serve((req, res) => {
        seen.push(`${req.url} ${req.headers.connection}`);
        res.end('{"status":"ready"}');
      }),
    );
    await check();
    await check();
    expect(seen).toEqual(['/readyz close', '/readyz close']);
  });

  it.each([503, 500, 404, 302])('fails on an answer of %i', async (status) => {
    const url = await serve((req, res) => {
      if (req.url === '/elsewhere') res.end('fine');
      else res.writeHead(status, { location: '/elsewhere' }).end();
    });
    await expect(uptimeCheck(url)()).rejects.toThrow(`/readyz answered ${status}`);
  });

  it('fails when nothing listens', async () => {
    // Port 2 is never handed out to a server that asks for any free port, as a port that was just freed can be.
    await expect(uptimeCheck('http://127.0.0.1:2/readyz')()).rejects.toMatchObject({
      message: 'fetch failed',
      cause: { code: 'ECONNREFUSED' },
    });
  });

  it('gives up on a silent server before AWS stops the check', async () => {
    const waited: number[] = [];
    const url = await serve(() => undefined);
    await expect(uptimeCheck(url, waited)()).rejects.toThrow(/timeout/i);
    const limit = Number(/^ {6}Timeout: (\d+)$/m.exec(template)?.[1]) * 1000;
    expect(waited).toHaveLength(1);
    expect(waited[0]).toBeLessThan(limit);
  });

  it('raises "Down" from the errors of the check, also when it does not run', () => {
    const down = template.slice(template.indexOf('\n  Down:\n'), template.indexOf('\nOutputs:'));
    expect(down).toContain('Namespace: AWS/Lambda');
    expect(down).toContain('MetricName: Errors');
    expect(down).toContain('Value: !Ref Uptime }');
    expect(down).toContain('TreatMissingData: breaching');
    expect(template).not.toContain('AWS::Route53::HealthCheck');
  });
});
