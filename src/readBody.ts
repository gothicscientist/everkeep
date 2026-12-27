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

/** The first bytes of an answer, fewer if it is shorter, and the same answer from its start. */
export async function peek(
  response: Response,
  bytes: number,
): Promise<{ head: Buffer; response: Response }> {
  if (!response.body) return { head: Buffer.alloc(0), response };
  const reader = response.body.getReader();
  const pieces: Uint8Array[] = [];
  let total = 0;
  let ended = false;
  while (total < bytes && !ended) {
    const { done, value } = await reader.read();
    if (done) {
      ended = true;
    } else {
      pieces.push(value);
      total += value.byteLength;
    }
  }
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(piece);
      if (ended) controller.close();
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  const { status, headers } = response;
  return {
    head: Buffer.concat(pieces).subarray(0, bytes),
    response: new Response(body, { status, headers }),
  };
}
