import { AgonesAllocator, agonesFromEnv } from './agones.js';
import { Services, configFromEnv } from './app.js';

const cfg = configFromEnv();
const prod = process.env.NODE_ENV === 'production';
if (prod) {
  // Dev defaults must never reach production.
  const bad = [
    cfg.sessionSecret === 'dev-only-session-secret' && 'SESSION_SECRET',
    cfg.fleetKey === 'dev-fleet-key' && 'FLEET_KEY',
    !cfg.ticketKeyPem && 'TICKET_KEY_PEM',
    cfg.allowedOrigins.includes('*') && 'ALLOWED_ORIGINS',
  ].filter(Boolean);
  if (bad.length) {
    console.error(`refusing to start: set ${bad.join(', ')}`);
    process.exit(1);
  }
}
const agones = agonesFromEnv();
const services = new Services({
  ...cfg,
  ...(agones ? { allocator: new AgonesAllocator(agones) } : {}),
});
const port = await services.start();
console.log(
  JSON.stringify({
    ts: new Date().toISOString(),
    level: 'info',
    msg: 'services listening',
    port,
    providers: cfg.oidc.map((p) => p.id),
    agones: !!agones,
  }),
);

let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    void services.stop().then(() => process.exit(0));
  });
