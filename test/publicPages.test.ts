import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { BASE_CSP, createApp } from '../src/app.js';
import { type CompanyDetails, loadCompanyDetails } from '../src/config.js';
import { silentLogger } from '../src/log.js';
import { fill, publicPages, type PublicPage } from '../src/publicPages.js';
import { publicPagesRouter } from '../src/routes/publicPages.js';
import { linkParams, setup } from './helpers/setup.js';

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
    routers: [publicPagesRouter({ pc: false, ...options })],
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
  });

  it('says what Ring and Google require', async () => {
    const privacy = await read('/privacy');
    expect(privacy).toContain(
      'use and transfer of information received from Google APIs to any other app will adhere to the ' +
        '<a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener noreferrer">' +
        'Google API Services User Data Policy</a>, including the Limited Use requirements.',
    );
    expect(privacy).toContain('deleted within 14 days');
    expect(privacy).toContain('in business since 2026');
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
    }
  });

  it('opens on support before the Ring keys exist, and on the start page after', async () => {
    await request(site()).get('/').expect(302).expect('Location', '/support');
    await request(site()).get('/readyz').expect(503);
    const { app } = setup({ company });
    expect(await read('/', app)).toContain('Own your Ring footage');
    expect(await read('/terms', app)).toContain('Terms of Service');
  });

  it('is linked from the start page and from the linking step', async () => {
    const { app } = setup({ company });
    const start = await read('/', app);
    for (const path of ['/privacy', '/terms', '/support']) expect(start).toContain(`href="${path}"`);
    const { nonce, time } = linkParams({ accountId: 'ava1.test', email: 'a@everkeep.test' });
    const res = await request(app).get('/ring/link').query({ nonce, time }).expect(200);
    expect(res.text).toContain(
      'By linking, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.',
    );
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
