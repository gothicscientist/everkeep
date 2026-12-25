import express, { Router } from 'express';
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

    it('returns 404 as JSON to a program', async () => {
    for (const accept of [undefined, '*/*', 'application/json']) {
      const get = request(app).get('/nope');
      if (accept) get.set('Accept', accept);
      const res = await get.expect(404);
      expect(res.body).toEqual({ error: 'not_found' });
    }
  });

  it('delegates to Express without crashing when an error occurs after headers are sent', async () => {
    const errors: { message: string; fields?: Record<string, unknown> }[] = [];
    const streaming = Router();
    streaming.get('/stream-fail', (_req, res, next) => {
      res.status(200).type('application/octet-stream');
      res.flushHeaders();
      res.write('partial');
      next(new Error('mid-stream failure'));
    });
    const streamApp = createApp({
      logger: {
        info: () => {},
        error: (message, fields) => void errors.push({ message, fields }),
      },
      routers: [streaming],
    });
    await expect(request(streamApp).get('/stream-fail')).rejects.toThrow();
    expect(errors).toEqual([
      { message: 'request failed', fields: { path: '/stream-fail', status: 500, error: 'Error' } },
    ]);
  });

  describe('in a browser', () => {
    const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
    const broken = Router();
    broken.get('/broken', () => {
      throw new Error('secret upstream detail');
    });
    broken.post('/broken', () => {
      throw new Error('secret upstream detail');
    });
    broken.get('/things/:id', (_req, res) => {
      res.json({});
    });
    broken.post('/note', express.urlencoded({ extended: false, limit: '1kb' }), (_req, res) => {
      res.json({});
    });
    const pages = createApp({ logger: silentLogger, routers: [broken] });

    const words = (res: request.Response) => {
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
      expect(res.text).toContain('<a class="btn" href="/"><span>Go to Everkeep</span></a>');
      expect(res.text).not.toMatch(/not_found|internal_error|bad_request|secret upstream|[{}]/);
      return res.text;
    };

    it('says in plain words that there is no such page', async () => {
      for (const path of ['/nope', '/assets/nope.css', '/api/nope', '/<script>alert(1)</script>']) {
        const text = words(await request(pages).get(path).set('Accept', BROWSER).expect(404));
        expect(text).toContain('<h1>We could not find that page</h1>');
        expect(text).not.toContain('alert(1)');
      }
      // An address that cannot be read at all.
      const text = words(await request(pages).get('/things/%E0%A4%A').set('Accept', BROWSER).expect(400));
      expect(text).toContain('<h1>We could not find that page</h1>');
    });

    it('says that there is no such page after a form was sent to it', async () => {
      const text = words(await request(pages).post('/nope').set('Accept', BROWSER).expect(404));
      expect(text).toContain('<h1>We could not find that page</h1>');
      expect(text).toContain('Nothing was changed.');
      expect(text).not.toContain('could not read');
    });

    it('keeps the tabs of the app for a signed-in customer, also when the database fails', async () => {
      const get = async (signedIn: () => boolean) =>
        words(
          await request(createApp({ logger: silentLogger, signedIn }))
            .get('/nope')
            .set('Accept', BROWSER)
            .expect(404),
        );
      const tabs = await get(() => true);
      expect(tabs).toContain('<nav class="tabs"');
      expect(tabs).not.toContain('aria-current');
      expect(await get(() => false)).not.toContain('<nav');
      const broken = await get(() => {
        throw new Error('database');
      });
      expect(broken).not.toContain('<nav');
    });

    it('says what to do after a mistake of ours, without its details', async () => {
      const read = words(await request(pages).get('/broken').set('Accept', BROWSER).expect(500));
      expect(read).toContain('<h1>Something went wrong</h1>');
      expect(read).toContain('Wait a moment, then reload this page.');
      expect(read).toContain('<a href="/support">Contact support</a>');

      // The change may have been made before the mistake.
      const sent = words(await request(pages).post('/broken').set('Accept', BROWSER).expect(500));
      expect(sent).toContain('Go back and reload the page to see if it worked.');

      const program = await request(pages).get('/broken').expect(500);
      expect(program.body).toEqual({ error: 'internal_error' });
    });

    it('says why a form did not go through', async () => {
      const send = (body: string, type = 'application/x-www-form-urlencoded') =>
        request(pages).post('/note').set('Content-Type', type).set('Accept', BROWSER).send(body);
      const long = words(await send(`note=${'x'.repeat(2000)}`).expect(413));
      expect(long).toContain('<h1>That did not work</h1>');
      expect(long).toContain('It was too long to send.');

      const odd = words(await send('note=x', 'application/x-www-form-urlencoded; charset=odd').expect(415));
      expect(odd).toContain('We could not read what was sent.');
    });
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
