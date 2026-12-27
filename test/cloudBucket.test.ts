import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { presignS3Get } from '../src/aws/sign.js';
import { createClipBucket } from '../src/cloud/bucket.js';
import { createFakeS3 } from './helpers/fakeS3.js';

const aws = { region: 'us-east-2', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' };

function world(options?: Parameters<typeof createFakeS3>[1]) {
  const s3 = createFakeS3('everkeep-clips', options);
  const bucket = createClipBucket(
    { bucket: 'everkeep-clips', kmsKeyId: 'key-1', aws },
    s3.fetchImpl,
    { sleep: async () => {}, now: () => Date.parse('2027-01-02T03:04:05Z') },
  );
  const folder = `clips/${randomUUID()}/`;
  return { s3, bucket, folder, key: `${folder}${randomUUID()}.mp4` };
}

async function* parts(...sizes: number[]) {
  for (const size of sizes) yield Buffer.alloc(size, 7);
}

describe('the clip bucket', () => {
  it('signs a link the way the AWS documentation shows', () => {
    const link = presignS3Get({
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      expiresSeconds: 86400,
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(new URL(link).searchParams.get('X-Amz-Signature')).toBe(
      'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('stores a clip encrypted with our key and reads it back in pieces', async () => {
    const { s3, bucket, key } = world();
    const data = Buffer.alloc(9 * 1024 * 1024, 3);
    await bucket.put(key, data);
    expect(s3.files().get(key)?.headers).toMatchObject({
      'x-amz-server-side-encryption': 'aws:kms',
      'x-amz-server-side-encryption-aws-kms-key-id': 'key-1',
      'content-type': 'video/mp4',
    });
    expect(await bucket.size(key)).toBe(data.length);
    const read: Buffer[] = [];
    for await (const piece of bucket.read(key, data.length)) read.push(piece);
    expect(read.length).toBe(2);
    expect(Buffer.concat(read).equals(data)).toBe(true);
    expect(await bucket.size(key.replace(/.{8}\.mp4$/, '00000000.mp4'))).toBeUndefined();
  });

  it('gives a link that ends after 5 minutes', async () => {
    const { bucket, key } = world();
    const link = new URL(await bucket.link(key, 'Front "Door"\r\n.mp4'));
    expect(link.pathname).toBe(`/${key}`);
    expect(link.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(link.searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="Front _Door___.mp4"',
    );
  });

  it('stores a large file in parts, and leaves nothing behind when it fails', async () => {
    const { s3, bucket, key } = world();
    await bucket.putParts(key, parts(100, 20));
    expect(s3.files().get(key)?.data?.length).toBe(120);
    expect(s3.uploads.size).toBe(0);

    const second = key.replace(/.{8}\.mp4$/, '00000000.mp4');
    await expect(
      bucket.putParts(
        second,
        (async function* () {
          yield Buffer.alloc(10);
          throw new Error('stopped');
        })(),
      ),
    ).rejects.toThrow('stopped');
    expect(s3.uploads.size).toBe(0);
    expect(s3.files().has(second)).toBe(false);
  });

  it('deletes old versions, delete markers and unfinished uploads, over many pages', async () => {
    const { s3, bucket, folder, key } = world({ versioned: true, page: 2 });
    await bucket.put(key, Buffer.from('old'));
    await bucket.put(key, Buffer.from('new'));
    await s3.fetchImpl(`https://${s3.host}/${key}`, { method: 'DELETE' });
    for (let n = 0; n < 3; n++) await bucket.put(`${folder}${randomUUID()}.mp4`, Buffer.from('x'));
    await s3.fetchImpl(`https://${s3.host}/${key}?uploads`, { method: 'POST' });
    const other = `clips/${randomUUID()}/${randomUUID()}.mp4`;
    await bucket.put(other, Buffer.from('of another customer'));

    expect(await bucket.purge(folder)).toEqual({ objects: 6, uploads: 1 });
    expect(s3.held()).toBe(1);
    expect(s3.files().has(other)).toBe(true);
    expect(await bucket.purge(folder)).toEqual({ objects: 0, uploads: 0 });
  });

  it('never deletes more than one customer or one file', async () => {
    const { s3, bucket, folder, key } = world();
    for (const prefix of ['', 'clips/', folder.slice(0, -1), `${key}x`, `clips/../${key}`]) {
      await expect(bucket.purge(prefix)).rejects.toThrow('Not a folder');
    }
    expect(s3.calls).toEqual([]);
  });

  it('does not take an answer it cannot read for "all gone"', async () => {
    const { s3, bucket, folder } = world();
    s3.state.fail = () => new Response('<html>hello</html>');
    await expect(bucket.purge(folder)).rejects.toThrow('cannot be read');
    s3.state.fail = () => new Response('', { status: 403 });
    await expect(bucket.purge(folder)).rejects.toThrow('403');
  });

  it('tries again when the bucket is busy, and not when it says no', async () => {
    const { s3, bucket, key } = world();
    let busy = 2;
    s3.state.fail = () => (busy-- > 0 ? new Response('', { status: 503 }) : undefined);
    await bucket.put(key, Buffer.from('x'));
    expect(s3.files().has(key)).toBe(true);
    s3.calls.length = 0;
    s3.state.fail = () => new Response('', { status: 403 });
    await expect(bucket.put(key, Buffer.from('x'))).rejects.toThrow('403');
    expect(s3.calls.length).toBe(1);
  });
});
