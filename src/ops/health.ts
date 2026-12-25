/** The container's own check. Healthy without Ring keys too: the server is then only waiting. */
let healthy = false;
try {
  const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/readyz`, {
    signal: AbortSignal.timeout(4_000),
  });
  const { reason } = (await response.json()) as { reason?: string };
  healthy = response.ok || reason === 'not_configured';
} catch {
  // not answering
}
process.exitCode = healthy ? 0 : 1;
