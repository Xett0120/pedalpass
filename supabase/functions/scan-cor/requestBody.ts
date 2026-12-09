// Two maximum-size Base64 photos, with room for JSON and identity fields.
const MAX_BODY_BYTES = 2_900_000;

export async function readScanRequest(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    void request.body?.cancel().catch(() => {});
    throw new RangeError('Request body too large');
  }
  if (!request.body) throw new SyntaxError('Missing request body');

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Request body too large');
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return JSON.parse(parts.join(''));
  } finally {
    reader.releaseLock();
  }
}
