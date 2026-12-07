/**
 * Onboarding metrics for the closed alpha (Gate 4): how many players start and finish the
 * tutorial, where they drop out, and who comes back a week later. Anonymous: a random client
 * id kept in localStorage, never the account or the name. Events are batched and sent to the
 * services when they are configured; offline they are dropped.
 */
const ID_KEY = 'spectrum.client';
let endpoint = '';
let queue: { event: string; detail: string; at: number }[] = [];
let timer = 0;

function clientId(): string {
  try {
    let id = localStorage.getItem(ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch {
    return 'no-storage';
  }
}

/** Record an event (sent within a few seconds, or when the page hides). */
export function onboarding(event: string, detail = ''): void {
  queue.push({ event, detail: detail.slice(0, 60), at: Date.now() });
  if (queue.length > 50) queue.shift();
  if (endpoint && !timer) timer = window.setTimeout(flush, 3000);
}

/** Point the reporter at the services (call once their URL is known). */
export function setOnboardingEndpoint(servicesUrl: string): void {
  endpoint = servicesUrl.replace(/\/$/, '') + '/onboarding';
  addEventListener('pagehide', flush);
  if (queue.length) timer = window.setTimeout(flush, 1000);
}

function flush(): void {
  timer = 0;
  if (!endpoint || !queue.length) return;
  const body = JSON.stringify({ client: clientId(), events: queue });
  queue = [];
  // sendBeacon survives the page closing; fetch is the fallback.
  if (!navigator.sendBeacon?.(endpoint, new Blob([body], { type: 'text/plain' })))
    void fetch(endpoint, { method: 'POST', body, keepalive: true }).catch(() => {});
}

/** Closed-alpha feedback from the front end; true when the services stored it. */
export async function sendFeedback(
  text: string,
  context: Record<string, unknown>,
): Promise<boolean> {
  if (!endpoint) return false;
  try {
    const r = await fetch(endpoint.replace(/\/onboarding$/, '/feedback'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client: clientId(), text, context }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

const reported = new Set<string>();

/**
 * Crash reporter: uncaught errors and rejections go to the services once per message per
 * session, so a loop that throws every frame sends one report, not thousands.
 */
export function installCrashReporter(build: string): void {
  const send = (message: string, stack: string) => {
    if (!endpoint || reported.has(message) || reported.size > 20) return;
    reported.add(message);
    const body = JSON.stringify({
      client: clientId(),
      message: message.slice(0, 500),
      stack: stack.slice(0, 4000),
      build,
    });
    void fetch(endpoint.replace(/\/onboarding$/, '/crash'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  };
  addEventListener('error', (e) =>
    send(String(e.message || 'error'), String((e.error as Error | undefined)?.stack ?? '')),
  );
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason as Error | undefined;
    send(String(r?.message ?? r ?? 'rejection'), String(r?.stack ?? ''));
  });
}
