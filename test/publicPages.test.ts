import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BASE_CSP, createApp } from '../src/app.js';
import { type CompanyDetails, loadCompanyDetails } from '../src/config.js';
import { silentLogger } from '../src/log.js';
import { fill, publicPages, type PublicPage } from '../src/publicPages.js';
import { publicPagesRouter } from '../src/routes/publicPages.js';
import { link, linkParams, setup } from './helpers/setup.js';

const ENV = {
  COMPANY_LEGAL_NAME: 'Pine & Moon LLC',
  COMPANY_POSTAL_ADDRESS: '1 Main St, Dover, DE 19901',
  COMPANY_STATE: 'Delaware',
  COMPANY_SINCE_YEAR: '2026',
  CONTACT_EMAIL_DOMAIN: 'everkeep.test',
  PAGES_EFFECTIVE_DATE: '2027-01-31',
};
const { company } = loadCompanyDetails(ENV);
const PATHS = ['/privacy', '/terms', '/delete-data', '/support'];

/** The server before the Ring keys exist: Google reviews the pages in this state. */
function site(options: { company?: CompanyDetails; pc?: boolean } = { company }) {
  return createApp({
    logger: silentLogger,
    notReady: () => 'not_configured',
    routers: [publicPagesRouter({ pc: false, app: false, ...options })],
  });
}

const read = async (path: string, app = site()) =>
  (await request(app).get(path).expect(200).expect('Content-Type', /html/)).text;

describe('public pages', () => {
  it.each(PATHS)('%s is complete, without a sign-in, blanks, scripts or inline styles', async (path) => {
    const res = await request(site()).get(path).expect(200);
    expect(res.headers['content-security-policy']).toBe(BASE_CSP);
    expect(res.text).toContain('Pine &#38; Moon LLC, 1 Main St, Dover, DE 19901');
    expect(res.text).toContain('Effective January 31, 2027');
    expect(res.text).toContain(`<a href="${path}" aria-current="page">`);
    for (const other of PATHS) expect(res.text).toContain(`href="${other}"`);
    expect(res.text).not.toMatch(/[[\]{}]|\*\*|undefined|draft/i);
    expect(res.text).not.toMatch(/<script|<style|style=/i);
    expect(res.text).not.toMatch(/\bPC\b|\bNAS\b|companion/i);
    expect(res.text).not.toMatch(/snapshot|court-ready|tamper-proof|renews/i);
    // Words that only an engineer or Ring's own staff would know.
    expect(res.text).not.toMatch(
      /e2e_encryption|token|hash|webhook|\bKMS\b|\bTLS\b|Native Ring|one-way|server-side|live glow|by default/i,
    );
  });

  it('describes the delete screen as it is', async () => {
    const world = setup({ company });
    const linked = await link(world, { accountId: 'ava1.test', email: 'a@everkeep.test' });
    const cookie = linked.headers['set-cookie']![0]!.split(';')[0]!;
    const signedIn = async (path: string) =>
      (await request(world.app).get(path).set('Cookie', cookie).expect(200)).text;
    const screen = await signedIn('/account/delete');
    const steps = await read('/delete-data', world.app);
    for (const label of ['Delete my Everkeep account', 'Delete my account']) {
      expect(screen).toContain(label);
      expect(steps).toContain(`<strong>${label}</strong>`);
    }
    expect(await signedIn('/settings')).toContain('<span>Delete my account</span>');
    expect(steps).toContain('unless you also tick the box that moves the <code>Everkeep</code> folder to the trash');
    expect(steps).toContain('Choose <strong><a href="/account/delete">Delete my account</a></strong>, tick');
    // Before the Ring keys exist that screen is not there yet.
    expect(await read('/delete-data')).not.toContain('/account/delete');
  });

  it('says the same about backups, logs and the mark of a deletion on both pages', async () => {
    for (const path of ['/privacy', '/delete-data']) {
      const text = await read(path);
      expect(text).toContain('backups are deleted within 14 days, and server logs after about 14 days.');
      expect(text).toContain('a coded mark of the deletion, so that if we restore a backup, we can delete the account again.');
      expect(text).toContain('href="https://myaccount.google.com/connections"');
    }
  });

  it('says what Ring and Google require', async () => {
    const privacy = await read('/privacy');
    expect(privacy).toContain(
      'use and transfer of information received from Google APIs to any other app will adhere to the ' +
        '<a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">' +
        'Google API Services User Data Policy</a>, including the Limited Use requirements.',
    );
    expect(privacy).toContain('deleted within 14 days');
    expect(privacy).toContain('once when your first clip is saved');
    expect(privacy).toContain('in business since 2026');
    // Who handles mail to support, and for how long it is kept.
    expect(privacy).toContain('Cloudflare forwards your message and Gmail holds it.');
    expect(privacy).toContain('delete support messages within 12 months after your case is closed');
    // Folders are found by a label in the customer's Drive, never by an identifier we keep.
    expect(privacy).not.toContain('identifier of the <code>Everkeep</code> folder');
    // Everything the app reads from Ring about a camera and an event.
    const ring = privacy.slice(privacy.indexOf('From your Ring account'), privacy.indexOf('From other places'));
    for (const kept of [
      'the identifier of the Ring location it is at (not the address)',
      'the names and identifiers of its camera modules',
      'the encrypted keys that let Everkeep reach your Ring account',
      'whether it is online, and when it went offline or came back',
      'whether motion detection is turned off',
      'whether its video encryption is on',
      'such as a person, a vehicle or a package',
      'the cameras and locations it covers',
    ]) {
      expect(ring).toContain(kept);
    }
    // Every section 2 bullet (Ring and other places) is short enough to scan on a phone.
    const section2 = privacy.slice(privacy.indexOf('2. Information we collect'), privacy.indexOf('3. How we use'));
    for (const item of section2.split('<li>').slice(1)) {
      const words = item.slice(0, item.indexOf('</li>')).replace(/<[^>]*>/g, '').trim().split(/\s+/);
      expect(words.length).toBeLessThanOrEqual(40);
    }
    expect(privacy).toContain('notes you write on incidents');
    expect(privacy).not.toContain('on clips or cases');
    // The customer types it before linking, so it is under "From other places", not Ring data.
    const other = section2.slice(section2.indexOf('From other places'));
    expect(ring).not.toContain('confirm it with a code');
    expect(other).toContain('we ask for it and confirm it with a code before linking.');
    expect(privacy).toContain('<a href="mailto:privacy@everkeep.test">privacy@<wbr>everkeep.test</a>');

    const terms = await read('/terms');
    for (const words of ['$2.99', 'no free trial', 'Paid through', 'My Apps', 'Delaware']) {
      expect(terms).toContain(words);
    }
    expect(await read('/delete-data')).toContain(
      'Deleting your Everkeep account does not cancel billing.',
    );
    const support = await read('/support');
    for (const words of ['mailto:abuse@everkeep.test', '24 hours', '5 business days']) {
      expect(support).toContain(words);
    }
  });

  it('mentions the PC and NAS program only when it is offered', async () => {
    expect(await read('/privacy', site({ company, pc: true }))).toContain('your own PC or NAS');
  });

  it('publishes nothing while a company detail is missing', async () => {
    for (const path of PATHS) {
      const res = await request(site({})).get(path).expect(404);
      expect(res.text).toContain('not published yet');
      expect(res.text).not.toMatch(/[[\]]|\{\{/);
      for (const other of PATHS) expect(res.text).not.toContain(`href="${other}"`);
    }
  });

  it('has a still start page before the Ring keys exist, and the real one after', async () => {
    const early = await request(site()).get('/').expect(200);
    expect(early.headers['content-security-policy']).toBe(BASE_CSP);
    expect(early.text).toContain('Automatic MP4 backup to Google Drive.');
    expect(early.text).toContain('Coming soon');
    // Nothing on it leads to a screen that does not run yet.
    const links = [...early.text.matchAll(/<a [^>]*href="([^"]+)"/g)].map(([, href]) => href);
    expect(links).toEqual(['/', '/privacy', '/terms', '/support']);
    for (const path of links) await request(site()).get(path!).expect(200);
    expect(early.text).not.toMatch(/<script|<form|\sstyle=|\bPC\b/);
    expect(await read('/', site({ company, pc: true }))).toContain('Google Drive or your PC.');
    // Without the company's details nothing is published, so there is no page with dead links.
    await request(site({})).get('/').expect(302).expect('Location', '/support');
    await request(site()).get('/readyz').expect(503);
    const { app } = setup({ company });
    const start = await read('/', app);
    expect(start).toContain('<title>Own your Ring footage · Everkeep</title>');
    expect(start).not.toContain('Coming soon');
    expect(await read('/terms', app)).toContain('Terms of Service');
  });

  it('is linked from the start page and from the linking step', async () => {
    const { app } = setup({ company });
    const start = await read('/', app);
    for (const path of ['/privacy', '/terms', '/support']) expect(start).toContain(`href="${path}"`);
    const { nonce, time } = linkParams({ accountId: 'ava1.test', email: 'a@everkeep.test' });
    const res = await request(app).get('/ring/link').query({ nonce, time }).expect(200);
    const agreement = res.text.indexOf(
      'By linking, you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.',
    );
    expect(agreement).toBeGreaterThan(0);
    expect(res.text.indexOf('to your Google Drive.')).toBeLessThan(agreement);
    expect(res.text.indexOf('Finish linking</span>')).toBeLessThan(agreement);
  });
});

describe('company details', () => {
  const live = { ...ENV, NODE_ENV: 'production' };

  it.each([
    ['COMPANY_LEGAL_NAME', '[Company legal name]'],
    ['COMPANY_POSTAL_ADDRESS', ' '],
    ['COMPANY_STATE', '[State, USA]'],
    ['COMPANY_SINCE_YEAR', '26'],
    ['CONTACT_EMAIL_DOMAIN', 'https://everkeep.test'],
    ['PAGES_EFFECTIVE_DATE', '2027-02-30'],
  ])('a live server does not start without a correct %s', (name, wrong) => {
    expect(loadCompanyDetails(live).company).toEqual(company);
    for (const value of [undefined, '', wrong]) {
      expect(() => loadCompanyDetails({ ...live, [name]: value })).toThrow(name);
      const staging = { ...live, APP_STAGE: 'staging', [name]: value };
      expect(loadCompanyDetails(staging)).toEqual({ missing: [name] });
    }
  });
});

/** The copy for reading on GitHub, with blanks for the company's details. */
function markdown(page: PublicPage): string {
  const blanks: CompanyDetails = {
    name: '[Company legal name]',
    address: '[Postal address]',
    state: '[State]',
    since: '[Year]',
    emailDomain: '[domain]',
    effectiveDate: '',
  };
  const text = (value: string) =>
    fill(value, blanks)
      .replace(/\[email:(\w+)\]/g, '`$1@[domain]`')
      .replace(/\[page:([\w-]+)\|([^\]]+)\]/g, '[$2](./$1.md)')
      .replace(/\[app:[^|]+\|([^\]]+)\]/g, '$1')
      .replace(/\[link:([^|]+)\|([^\]]+)\]/g, '[$2]($1)');
  const list = (items: string[]) => items.map((item) => `- ${text(item)}`).join('\n');
  return [
    `# ${page.title}`,
    '> Made from `src/publicPages.ts`. Do not edit here. The live page has the real details instead of the [blanks].',
    page.lead,
    ...(page.glance ? ['## At a glance', list(page.glance)] : []),
    ...(page.contacts ?? []).map(([name, kind, words]) => `**${name}:** \`${kind}@[domain]\`. ${words}`),
    ...(page.faqs ? ['## Frequently asked questions'] : []),
    ...(page.faqs ?? []).flatMap(([question, answer]) => [`### ${question}`, text(answer)]),
    ...page.sections.flatMap(({ heading, blocks }) => [
      `## ${heading}`,
      ...blocks.map(([kind, content]) => {
        if (kind === 'ul') return list(content as string[]);
        if (kind === 'ol') return (content as string[]).map((item, i) => `${i + 1}. ${text(item)}`).join('\n');
        return `${kind === 'p' ? '' : '> '}${text(content as string)}`;
      }),
    ]),
    '',
  ].join('\n\n').trimEnd() + '\n';
}

describe('docs/public-pages', () => {
  // After a change to the texts: npx vitest run test/publicPages.test.ts -u
  it.each(publicPages(false).map((page) => [page.slug, page] as const))('%s.md is up to date', async (slug, page) => {
    await expect(markdown(page)).toMatchFileSnapshot(`../docs/public-pages/${slug}.md`);
  });
});
