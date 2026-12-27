import { describe, expect, it } from 'vitest';
import { loadEmailConfig } from '../src/config.js';
import { signAwsV4 } from '../src/aws/sign.js';
import { createEmailTransport, EmailSendError } from '../src/email/ses.js';
import {
  renderBackOnlineEmail,
  renderFirstClipSavedEmail,
  renderLinkCodeEmail,
  renderMonthlyDigestEmail,
  renderOfflineGapEmail,
  renderRingLinkEndedEmail,
  renderSavingStoppedEmail,
  renderSignInEmail,
} from '../src/email/templates.js';

describe('email config and SES v2 transport', () => {
  it('returns undefined until SES_FROM_EMAIL is set and blocks simulator in production', () => {
    expect(loadEmailConfig({})).toBeUndefined();
    expect(() =>
      loadEmailConfig({
        NODE_ENV: 'production',
        SES_FROM_EMAIL: 'alerts@everkeep.example',
        EMAIL_SIMULATOR_URL: 'http://localhost:4000',
      }),
    ).toThrow('EMAIL_SIMULATOR_URL cannot be set in production');

    expect(() =>
      loadEmailConfig({
        NODE_ENV: 'production',
        SES_FROM_EMAIL: 'alerts@everkeep.example',
        AWS_REGION: 'us-east-1',
        AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
        AWS_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toThrow('COMPANY_POSTAL_ADDRESS');

    expect(() =>
      loadEmailConfig({
        SES_FROM_EMAIL: 'alerts@everkeep.example',
        AWS_REGION: 'bad region',
        AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
        AWS_SECRET_ACCESS_KEY: 'secret',
      }),
    ).toThrow('AWS_REGION');
  });

  it('does not start a live server without an address to send sign-in codes from', () => {
    for (const SES_FROM_EMAIL of [undefined, '', ' ']) {
      const live = { NODE_ENV: 'production', SES_FROM_EMAIL };
      expect(() => loadEmailConfig(live)).toThrow('SES_FROM_EMAIL is required on a live server');
      expect(loadEmailConfig({ ...live, APP_STAGE: 'staging' })).toBeUndefined();
      expect(loadEmailConfig({ SES_FROM_EMAIL })).toBeUndefined();
    }
  });

  it('does not start with a sender that is not one email address', () => {
    for (const SES_FROM_EMAIL of [
      'nonsense',
      'a@b',
      'Everkeep <hello@example.com>',
      'Everkeep<hello@example.com>',
      '<hello@example.com>',
      'a@example.com, b@example.com',
      'hello@example..com',
      'hello@.example.com',
      'hello@example.com.',
      'hello@-example.com',
      'hello@example-.com',
      'hello@example.123',
      '.hello@example.com',
      'hello.@example.com',
      'he..llo@example.com',
      '"hello"@example.com',
    ]) {
      for (const NODE_ENV of ['development', 'production']) {
        expect(() => loadEmailConfig({ NODE_ENV, SES_FROM_EMAIL })).toThrow(
          'SES_FROM_EMAIL must be one email address',
        );
      }
    }

    const valid = loadEmailConfig({
      SES_FROM_EMAIL: '  Hello+alerts@Sub.Example.com  ',
      EMAIL_SIMULATOR_URL: 'http://127.0.0.1:4999',
    });
    expect(valid?.fromEmail).toBe('Hello+alerts@Sub.Example.com');
  });

  it('signs AWS SES v2 requests with deterministic Signature Version 4 headers', async () => {
    const fixedDate = new Date('2026-12-25T12:00:00.000Z');
    const sig1 = signAwsV4({
      method: 'POST',
      url: 'https://email.us-east-1.amazonaws.com/v2/email/outbound-emails',
      region: 'us-east-1',
      service: 'ses',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      sessionToken: 'session-tok',
      contentType: 'application/json',
      body: '{"test":true}',
      now: fixedDate,
    });
    const sig2 = signAwsV4({
      method: 'POST',
      url: 'https://email.us-east-1.amazonaws.com/v2/email/outbound-emails',
      region: 'us-east-1',
      service: 'ses',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      sessionToken: 'session-tok',
      contentType: 'application/json',
      body: '{"test":true}',
      now: fixedDate,
    });

    expect(sig1).toEqual(sig2);
    expect(sig1['X-Amz-Date']).toBe('20261225T120000Z');
    expect(sig1['X-Amz-Security-Token']).toBe('session-tok');
    expect(sig1.Authorization).toContain(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20261225/us-east-1/ses/aws4_request',
    );
    expect(sig1.Authorization).toContain(
      'SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date;x-amz-security-token',
    );
  });

  it('delivers SES v2 SendEmail payloads with RFC 8058 unsubscribe headers', async () => {
    const captured: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] =
      [];
    const fakeFetch: typeof fetch = async (input, init) => {
      captured.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({ MessageId: 'ses-msg-42' }), { status: 200 });
    };

    const config = loadEmailConfig({
      SES_FROM_EMAIL: 'alerts@everkeep.example',
      SES_FROM_NAME: 'Everkeep',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
      SES_CONFIGURATION_SET: 'everkeep-prod',
    })!;
    const transport = createEmailTransport(
      config,
      fakeFetch,
      () => new Date('2026-12-25T12:00:00.000Z'),
    );

    const res = await transport.send({
      to: 'owner@example.com',
      subject: 'Hello',
      html: '<p>Hi</p>',
      text: 'Hi',
      headers: {
        'List-Unsubscribe': '<https://everkeep.test/alerts/unsubscribe?token=abc>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });

    expect(res.messageId).toBe('ses-msg-42');
    expect(captured).toHaveLength(1);
    expect(captured[0]!.url).toBe('https://email.us-east-1.amazonaws.com/v2/email/outbound-emails');
    expect(captured[0]!.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(captured[0]!.body).toMatchObject({
      FromEmailAddress: '"Everkeep" <alerts@everkeep.example>',
      Destination: { ToAddresses: ['owner@example.com'] },
      ConfigurationSetName: 'everkeep-prod',
      Content: {
        Simple: {
          Subject: { Data: 'Hello', Charset: 'UTF-8' },
          Headers: [
            {
              Name: 'List-Unsubscribe',
              Value: '<https://everkeep.test/alerts/unsubscribe?token=abc>',
            },
            { Name: 'List-Unsubscribe-Post', Value: 'List-Unsubscribe=One-Click' },
          ],
        },
      },
    });
  });

  it('throws EmailSendError on SES failure, cancels error bodies, and works with local simulator', async () => {
    let sesCancelled = false;
    const failFetch: typeof fetch = async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
        },
        cancel() {
          sesCancelled = true;
        },
      });
      return new Response(body, { status: 400 });
    };
    const sesCfg = loadEmailConfig({
      SES_FROM_EMAIL: 'alerts@everkeep.example',
      AWS_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    })!;
    await expect(
      createEmailTransport(sesCfg, failFetch).send({
        to: 'a@b.com',
        subject: 's',
        html: 'h',
        text: 't',
      }),
    ).rejects.toBeInstanceOf(EmailSendError);
    expect(sesCancelled).toBe(true);

    let simCancelled = false;
    const simFailFetch: typeof fetch = async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([4, 5]));
        },
        cancel() {
          simCancelled = true;
        },
      });
      return new Response(body, { status: 500 });
    };
    const simCfg = loadEmailConfig({
      SES_FROM_EMAIL: 'alerts@everkeep.example',
      EMAIL_SIMULATOR_URL: 'http://127.0.0.1:4999',
    })!;
    await expect(
      createEmailTransport(simCfg, simFailFetch).send({
        to: 'a@b.com',
        subject: 's',
        html: 'h',
        text: 't',
      }),
    ).rejects.toBeInstanceOf(EmailSendError);
    expect(simCancelled).toBe(true);

    const simFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ messageId: 'sim-1' }), { status: 200 });
    const out = await createEmailTransport(simCfg, simFetch).send({
      to: 'a@b.com',
      subject: 's',
      html: 'h',
      text: 't',
    });
    expect(out.messageId).toBe('sim-1');
  });

  it('escapes HTML safely and keeps Drive-only emails free of PC/NAS/companion text', () => {
    const xss = '<script>alert("x")</script>';
    const emails = [
      renderSignInEmail({
        code: '123456',
        magicUrl: 'https://everkeep.test/auth/magic?token=abc',
        expiresMinutes: 10,
        companyName: xss,
        postalAddress: '123 Pine St',
      }),
      renderSavingStoppedEmail({
        reason: 'drive_disconnected',
        openUrl: 'https://everkeep.test/ring/linked',
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
      }),
      renderRingLinkEndedEmail({
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
        pc: false,
      }),
      renderOfflineGapEmail({
        cameras: [xss],
        sinceText: '1:40 PM',
        stillOffline: [xss],
        activeOthers: ['Front Door'],
        openUrl: 'https://everkeep.test/clips',
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
        pc: false,
      }),
      renderBackOnlineEmail({
        cameras: [{ camera: xss, times: '1:40 to 2:20 PM', duration: '40 min' }],
        openUrl: 'https://everkeep.test/clips',
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
      }),
      renderMonthlyDigestEmail({
        monthLabel: 'October',
        monthCount: 12,
        totalSaved: 12,
        past180Days: 0,
        first180Date: 'Apr 10, 2027',
        activeCameras: 2,
        failedCount: 1,
        failedNote: xss,
        cameraCounts: [{ camera: xss, clips: 12 }],
        notes: [xss],
        openUrl: 'https://everkeep.test/clips',
        failedUrl: 'https://everkeep.test/clips?show=not_saved',
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
        savedIn: 'drive',
      }),
      renderFirstClipSavedEmail({
        camera: xss,
        timeText: 'Dec 1, 2026, 9:12 AM',
        openUrl: 'https://everkeep.test/clips',
        emailsUrl: 'https://everkeep.test/settings/emails',
        stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
      }),
    ];

    for (const mail of emails) {
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).not.toMatch(/\b(PC|NAS|companion)\b/i);
      expect(mail.text).not.toMatch(/\b(PC|NAS|companion)\b/i);
    }
  });

  describe('says each thing once', () => {
    const footer = {
      openUrl: 'https://everkeep.test/clips',
      emailsUrl: 'https://everkeep.test/settings/emails',
      stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
      companyName: 'Everkeep LLC',
      postalAddress: '123 Pine St',
      savedIn: 'drive' as const,
    };
    const month = (more: Partial<Parameters<typeof renderMonthlyDigestEmail>[0]> = {}) =>
      renderMonthlyDigestEmail({
        ...footer,
        monthLabel: 'November',
        monthCount: 412,
        totalSaved: 412,
        past180Days: 0,
        activeCameras: 1,
        failedCount: 0,
        cameraCounts: [{ camera: 'Front Door', clips: 412 }],
        notes: [],
        failedUrl: 'https://everkeep.test/clips?show=not_saved',
        ...more,
      });
    const times = (text: string, part: string) => text.split(part).length - 1;
    /** The green, quiet or ember line under the banner. */
    const LIVE = '4px solid #34A877';

    it('gives the first month its number once, with one camera', () => {
      const mail = month();
      expect(mail.subject).toBe('412 clips saved in November');
      expect(times(mail.text, '412')).toBe(1);
      expect(mail.text).toContain('1 camera in your plan');
      expect(mail.text).not.toContain('1 cameras');
      expect(mail.text).not.toContain('Front Door');
      expect(mail.html).toContain(LIVE);
    });

    it('keeps four- and five-digit numbers whole in a busy month', () => {
      const mail = month({
        monthCount: 12_480,
        totalSaved: 98_214,
        past180Days: 31_406,
        activeCameras: 2,
        failedCount: 14,
        failedNote: 'Google Drive was full.',
        cameraCounts: [
          { camera: 'Front Door', clips: 12_000 },
          { camera: 'Garage', clips: 480 },
        ],
      });
      for (const once of ['12,480', '98,214', '31,406', "14 clips weren't saved."]) {
        expect(times(mail.text, once)).toBe(1);
      }
      expect(mail.text).toContain('Garage: 480');
      expect(mail.html).toMatch(/white-space:nowrap;">98,214</);
      expect(mail.text).not.toMatch(/^0 not saved$/m);
    });

    it('does not cheer when nothing was saved', () => {
      const quiet = month({ monthCount: 0, cameraCounts: [] });
      expect(quiet.subject).toBe('No clips saved in November');
      expect(quiet.text).toContain('412 saved so far');
      expect(quiet.html).not.toContain(LIVE);

      const failed = month({ monthCount: 0, totalSaved: 0, failedCount: 3, cameraCounts: [] });
      expect(failed.text).toContain("3 clips weren't saved.");
      expect(failed.html).not.toContain(LIVE);
      expect(failed.html).toContain('background:#3B1E12');
    });

    it('calls a month without activity quiet, not a failure', () => {
      const mail = month({ monthCount: 0, cameraCounts: [], quiet: true });
      expect(mail.subject).toBe('No new clips in November');
      expect(mail.text).toContain('Ring reported no activity.');
      expect(mail.text).toContain('412 saved so far');
      expect(mail.html).not.toContain('background:#3B1E12');
      expect(month({ monthCount: 0, failedCount: 3 }).text).not.toContain('no activity');
    });

    it('says where the clips of the month really are', () => {
      expect(month().text).toContain('Safe in your Google Drive.');
      expect(month({ savedIn: 'either' }).text).toContain('Safe in your Google Drive, PC or NAS.');
      const pc = month({ savedIn: 'pc' });
      expect(pc.text).toContain('Safe on your PC or NAS.');
      for (const body of [pc.html, pc.text]) expect(body).not.toContain('Drive');
    });

    it('does not count cameras after the plan ended', () => {
      expect(month({ activeCameras: 0 }).text).not.toContain('in your plan');
    });

    it('says in both versions how long the linking code lasts and that it works once', () => {
      const mail = renderLinkCodeEmail({
        code: '482913',
        expiresMinutes: 9,
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
      });
      const seen = mail.html.replace(/<div style="display:none.*?<\/div>/s, '');
      for (const body of [seen, mail.text]) {
        expect(times(body, 'Expires in 9 minutes and works once.')).toBe(1);
      }
    });

    it('puts the sign-in time and button in once, and the code copies as six digits', () => {
      const mail = renderSignInEmail({
        code: '482913',
        magicUrl: 'https://everkeep.test/auth/magic?token=t',
        expiresMinutes: 10,
        companyName: 'Everkeep LLC',
        postalAddress: '123 Pine St',
      });
      const seen = mail.html.replace(/<div style="display:none.*?<\/div>/s, '');
      expect(times(seen, 'Expires in 10 minutes')).toBe(1);
      expect(times(seen, '>Sign in to Everkeep<')).toBe(1);
      expect(seen.replace(/<[^>]+>/g, '')).toContain('482913');
      for (const part of ['The code and the link work once.', 'Enter this code in Everkeep']) {
        expect(mail.html).toContain(part);
        expect(mail.text).toContain(part);
      }
    });

    it.each([
      ['storage_full', 'Free up space to keep saving to Drive.', 'Manage storage', 'https://one.google.com/storage'],
      ['drive_disconnected', 'Reconnect to keep saving to Drive.', 'Reconnect Drive', 'https://everkeep.test/ring/linked'],
      ['no_destination', 'Connect Google Drive to save them.', 'Connect Drive', 'https://everkeep.test/ring/linked'],
      ['pc_off', 'Check that it is on and Everkeep is running, before Ring deletes your clips.', 'Check PC or NAS', 'https://everkeep.test/ring/linked'],
      ['pc_folder_missing', 'Connect its drive or share again, before Ring deletes your clips.', 'Check PC or NAS', 'https://everkeep.test/ring/linked'],
      ['pc_drive_failing', 'Check the drive or choose another folder, before Ring deletes your clips.', 'Check PC or NAS', 'https://everkeep.test/ring/linked'],
      ['pc_disk_full', 'Free up space there, before Ring deletes your clips.', 'Check PC or NAS', 'https://everkeep.test/ring/linked'],
      ['pc_read_only', 'Let Everkeep write in that folder again, before Ring deletes your clips.', 'Check PC or NAS', 'https://everkeep.test/ring/linked'],
    ] as const)('says one thing above one button: %s', (reason, line, label, url) => {
      const mail = renderSavingStoppedEmail({ ...footer, reason, openUrl: 'https://everkeep.test/ring/linked' });
      const body = mail.html.slice(mail.html.indexOf('</h1>'), mail.html.indexOf('Change emails'));
      expect(body.match(/<p[ >]/g)).toHaveLength(3); // the line, the button, the links below
      expect(times(body, line)).toBe(1);
      expect(body).toContain(`href="${url}"`);
      expect(mail.text).toContain(`${line}\n\n${label}: ${url}`);
    });

    it('warns once not to share a linking code', () => {
      const mail = renderLinkCodeEmail({ ...footer, code: '482913', expiresMinutes: 9 });
      expect(mail.text).toContain("Didn't request this? Don't share this code.");
      expect(mail.html).toContain('Didn&#39;t request this? Don&#39;t share this code.');
    });

    it('names a single camera that is back once, and lists several', () => {
      const front = { camera: 'Front Door', times: '1:40 PM to 2:20 PM', duration: '40 min' };
      const one = renderBackOnlineEmail({ ...footer, cameras: [front] });
      const body = one.html.slice(one.html.indexOf('<h1'));
      expect(times(body, 'Front Door')).toBe(1);
      expect(times(body, 'Saving again.')).toBe(1);
      expect(body).toContain('>Offline 1:40\u00a0PM to 2:20\u00a0PM (40\u00a0min)</p>');
      expect(one.text).toContain('Front Door offline, 1:40 PM to 2:20 PM (40 min)');

      const two = renderBackOnlineEmail({
        ...footer,
        cameras: [front, { ...front, camera: 'Garage', duration: '1 hr 25 min' }],
      });
      expect(times(two.html.slice(two.html.indexOf('<h1')), 'Saving again.')).toBe(1);
      expect(two.html).toContain('<strong>Garage</strong>');
      expect(two.html).toContain('(1\u00a0hr\u00a025\u00a0min)</span>');
      expect(two.text).toContain('Garage offline, 1:40 PM to 2:20 PM (1 hr 25 min)');
    });
  });

  it('sells nothing in the one-time first clip email', () => {
    const footer = {
      emailsUrl: 'https://everkeep.test/settings/emails',
      stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
      companyName: 'Everkeep LLC',
      postalAddress: '123 Pine St',
    };
    const first = renderFirstClipSavedEmail({
      ...footer,
      camera: 'Front Door',
      timeText: 'Dec 1, 2026, 9:12 AM',
      openUrl: 'https://everkeep.test/clips',
    });
    expect(first.text).toContain('Front Door, Dec 1, 2026, 9:12 AM');
    for (const body of [first.html, first.text]) {
      expect(body).toContain('You get this email once.');
      // Not every camera in a plan can be saved: an encrypted one cannot.
      expect(body).toContain('Everkeep automatically saves eligible clips from cameras in your plan.');
      expect(body).not.toMatch(/\$|upgrade|add (a|another) camera/i);
    }
    expect(first.headers?.['List-Unsubscribe']).toBe(`<${footer.stopUrl}>`);
    expect(first.text).toContain(footer.emailsUrl);
    expect(first.html).toContain('123 Pine St');
  });
});

describe('offline email with cameras from an earlier email', () => {
  const render = (cameras: string[], stillOffline?: string[], sinceEach?: string[]) =>
    renderOfflineGapEmail({
      cameras,
      sinceText: '1:40 PM',
      sinceEach,
      stillOffline,
      activeOthers: [],
      openUrl: 'https://everkeep.test/clips',
      emailsUrl: 'https://everkeep.test/settings/emails',
      stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
      companyName: 'Everkeep LLC',
      postalAddress: '123 Pine St',
      pc: false,
    });

  it('counts and names every camera, and says which time belongs to which', () => {
    const one = render(['Garage'], ['Front Door']);
    expect(one.subject).toBe('2 cameras are offline');
    expect(one.text).toContain(
      "Garage, since 1:40 PM. Front Door is still offline. New clips can't be saved until they reconnect.",
    );
    expect(one.text).not.toContain('dropped together');
    const oneBody = one.html.slice(one.html.indexOf('<table'));
    expect(oneBody.split('Garage').length - 1).toBe(1);
    expect(oneBody.split('Since 1:40\u00a0PM').length - 1).toBe(1);
    expect(oneBody.split('Front Door').length - 1).toBe(1);
    expect(oneBody.split('Still offline').length - 1).toBe(1);
    const four = render(['Garage', 'Backyard'], ['Front Door', 'Driveway']);
    expect(four.subject).toBe('4 cameras are offline');
    expect(four.text).toContain(
      'Garage and Backyard, since 1:40 PM. Front Door and Driveway are still offline.',
    );
    expect(four.text).not.toContain('dropped together');
    const fourBody = four.html.slice(four.html.indexOf('<table'));
    for (const camera of ['Garage', 'Backyard', 'Front Door', 'Driveway']) {
      expect(fourBody.split(camera).length - 1).toBe(1);
    }
    expect(fourBody.split('Still offline').length - 1).toBe(2);
  });

  it('never splits a date or a time over two lines', () => {
    const since = 'Dec 25, 2026, 1:40 PM';
    const whole = 'Dec\u00a025,\u00a02026, 1:40\u00a0PM';
    const list = render(['Garage', 'Backyard'], undefined, [since, since]);
    expect(list.html.split(`Since ${whole}`).length - 1).toBe(2);
    expect(list.text).toContain(`Garage since ${since}`);

    const back = renderBackOnlineEmail({
      cameras: [
        { camera: 'Garage', times: 'Dec 25, 2026 11:40 PM to Dec 26, 2026 1:05 AM', duration: '1 hr 25 min' },
      ],
      openUrl: 'https://everkeep.test/clips',
      emailsUrl: 'https://everkeep.test/settings/emails',
      stopUrl: 'https://everkeep.test/alerts/unsubscribe?token=t',
      companyName: 'Everkeep LLC',
      postalAddress: '123 Pine St',
    });
    expect(back.html).toContain(
      '>Offline Dec\u00a025,\u00a02026 11:40\u00a0PM to Dec\u00a026,\u00a02026 1:05\u00a0AM (1\u00a0hr\u00a025\u00a0min)</p>',
    );
    expect(back.text).toContain('Garage offline, Dec 25, 2026 11:40 PM to Dec 26, 2026 1:05 AM (1 hr 25 min)');
  });

  it('stays as it was without one', () => {
    for (const none of [undefined, []]) {
      const email = render(['Garage'], none);
      expect(email.subject).toBe('Garage is offline');
      expect(email.text).toContain("Since 1:40 PM. New clips can't be saved until it reconnects.");
      expect(render(['Garage', 'Backyard'], none).text).toContain('They dropped together.');
    }
  });
});
