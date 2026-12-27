import { describe, expect, it } from 'vitest';
import { peek, readBody } from '../src/readBody.js';

/** An answer that arrives in these pieces, and whether it was cancelled. */
function answer(pieces: string[], options: { breaks?: boolean } = {}) {
  const left = [...pieces];
  const seen = { cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const piece = left.shift();
        if (piece !== undefined) controller.enqueue(Buffer.from(piece));
        else if (options.breaks) controller.error(new Error('connection lost'));
        else controller.close();
      },
      cancel() {
        seen.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  const response = new Response(body, { status: 206, headers: { 'Content-Type': 'video/mp4' } });
  return { response, seen, left };
}

const all = (response: Response) =>
  readBody(response, 1000, () => new Error('too large')).then(String);

describe('peek', () => {
  it.each([
    ['one piece', ['0123456789']],
    ['many small pieces', [...'0123456789']],
    ['a piece that ends where the look ends', ['01234567', '89']],
  ])('shows the start of %s and still gives everything', async (_name, pieces) => {
    const { head, response } = await peek(answer(pieces).response, 8);
    expect(head.toString()).toBe('01234567');
    expect(response.status).toBe(206);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(await all(response)).toBe('0123456789');
  });

  it.each([[['012']], [[]]])('takes an answer that is shorter: %j', async (pieces) => {
    const { head, response } = await peek(answer(pieces).response, 8);
    expect(head.toString()).toBe(pieces.join(''));
    expect(await all(response)).toBe(pieces.join(''));
  });

  it('takes an answer without a body', async () => {
    const { head, response } = await peek(new Response(null), 8);
    expect(head).toHaveLength(0);
    expect(await all(response)).toBe('');
  });

  it('does not read ahead of whoever reads the rest, and passes on that they stopped', async () => {
    const { response, seen, left } = answer(['01234567', 'a', 'b', 'c', 'd']);
    const peeked = await peek(response, 8);
    await new Promise((done) => setTimeout(done, 10));
    expect(left.length).toBeGreaterThanOrEqual(3);
    await peeked.response.body!.cancel();
    expect(seen.cancelled).toBe(true);
  });

  it('never passes off a broken download as a complete one', async () => {
    const early = answer(['0123'], { breaks: true });
    await expect(peek(early.response, 8)).rejects.toThrow('connection lost');
    const late = await peek(answer(['01234567', '89'], { breaks: true }).response, 8);
    await expect(all(late.response)).rejects.toThrow('connection lost');
  });
});
