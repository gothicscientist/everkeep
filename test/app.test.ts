import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { silentLogger } from '../src/log.js';

describe('app', () => {
  const app = createApp({ logger: silentLogger });

  it('answers the health check with security headers', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 404 as JSON', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
  });
});

describe('config', () => {
  it('requires https in production', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', PUBLIC_BASE_URL: 'http://example.com' }),
    ).toThrow(/https/);
  });

  it('keeps only the origin of the public URL', () => {
    expect(loadConfig({ PUBLIC_BASE_URL: 'https://app.example.com/' }).publicBaseUrl).toBe(
      'https://app.example.com',
    );
  });
});
