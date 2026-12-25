/**
 * Reads an answer into memory up to `maxBytes`, stopping early so one file cannot exhaust
 * the server. With a Content-Length, the bytes go straight to their final place: joining
 * the pieces afterwards would need the memory of a large video twice.
 */
export async function readBody(
  response: Response,
  maxBytes: number,
  tooLarge: () => Error,
): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) return Buffer.alloc(0);

  let whole =
    Number.isInteger(declared) && declared > 0 ? Buffer.allocUnsafeSlow(declared) : undefined;
  const pieces: Uint8Array[] = [];
  let total = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        await reader.cancel();
        throw tooLarge();
      }
      if (whole && total + value.byteLength > whole.length) {
        // More than announced, for example because the answer was compressed.
        pieces.push(whole.subarray(0, total));
        whole = undefined;
      }
      if (whole) whole.set(value, total);
      else pieces.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  // Never past what arrived: the rest of the memory was not cleared.
  return whole ? whole.subarray(0, total) : Buffer.concat(pieces, total);
}
