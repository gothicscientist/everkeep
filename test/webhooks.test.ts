import { describe, expect, it } from 'vitest';
import { link, setup } from './helpers/setup.js';
import { deliver, ringPayload, sign } from './helpers/webhooks.js';

const alice = { accountId: 'account-alice', email: 'alice@example.com' };
const motion = () => ({
  accountId: alice.accountId,
  type: 'motion_detected',
  attributes: { source: 'device-1', sub_type: 'motion', timestamp: Date.now() },
});

describe('ring webhooks', () => {
  async function linked() {
    const events: string[] = [];
    const context = setup({ onDeviceEvent: async (event) => void events.push(event.source) });
    await link(context, alice);
    return { context, events };
  }

  it('rejects a missing or wrong signature and a changed body', async () => {
    const { context, events } = await linked();
    const body = ringPayload(motion());
    await deliver(context.app, body, '').expect(401);
    await deliver(context.app, body, sign(body, 'another-key')).expect(401);
    await deliver(context.app, `${body} `, sign(body)).expect(401);
    await context.queue.idle();
    expect(events).toEqual([]);
  });

  it('processes a redelivered event once', async () => {
    const { context, events } = await linked();
    const body = ringPayload({ ...motion(), requestId: 'same' });
    await deliver(context.app, body).expect(200);
    await deliver(context.app, body).expect(200);
    await context.queue.idle();
    expect(events).toEqual(['device-1']);
  });

  it('ignores accounts that are not linked and unknown event types', async () => {
    const { context, events } = await linked();
    await deliver(context.app, ringPayload({ ...motion(), accountId: 'stranger' })).expect(200);
    await deliver(context.app, ringPayload({ ...motion(), type: 'something_new' })).expect(200);
    await context.queue.idle();
    expect(events).toEqual([]);
  });

  it('rejects a signed body that is not an event', async () => {
    const { context } = await linked();
    await deliver(context.app, '{"meta":{}}').expect(400);
  });

  it('deletes the customer when the app is removed, without calling Ring', async () => {
    const { context } = await linked();
    const callsBefore = context.fake.requests.length;

    await deliver(
      context.app,
      ringPayload({ accountId: alice.accountId, type: 'app_integration_removed' }),
    ).expect(200);
    await context.queue.idle();

    expect(await context.stores.connections.get(alice.accountId)).toBeUndefined();
    expect(context.fake.requests).toHaveLength(callsBefore);
  });
});
