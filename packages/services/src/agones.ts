/**
 * Quick play asks Agones for a fresh game server when no listed server has room: a
 * GameServerAllocation through the Agones allocator service (REST over mutual TLS).
 * https://agones.dev/site/docs/advanced/allocator-service/
 */
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import type { Allocator } from './lobby.js';

export interface AgonesAllocatorConfig {
  /** e.g. https://allocator.us-east.example.com:443 (one per cluster). */
  urls: Record<string, string>;
  namespace: string;
  /** Fleet name per region; the selector matches `agones.dev/fleet`. */
  fleet: (region: string) => string;
  /** Client certificate, key and the allocator's CA (PEM files). */
  certFile: string;
  keyFile: string;
  caFile: string;
  /**
   * How players reach an allocated server. Browsers on an https page need wss://, which an IP
   * and port can't offer: production puts a TLS proxy per region in front of the game servers
   * and routes by name, e.g. `wss://{region}.play.example.com/gs/{name}`. Default: `ws://{address}:{port}`.
   */
  addressTemplate: string;
}

interface AllocationResponse {
  gameServerName: string;
  address: string;
  ports: { name: string; port: number }[];
}

export function agonesFromEnv(env = process.env): AgonesAllocatorConfig | null {
  if (!env.AGONES_ALLOCATOR_URLS) return null;
  return {
    urls: JSON.parse(env.AGONES_ALLOCATOR_URLS) as Record<string, string>,
    namespace: env.AGONES_NAMESPACE ?? 'default',
    fleet: (region) => (env.AGONES_FLEET_PREFIX ?? 'spectrum-') + region,
    certFile: env.AGONES_CLIENT_CERT ?? '/etc/allocator/tls.crt',
    keyFile: env.AGONES_CLIENT_KEY ?? '/etc/allocator/tls.key',
    caFile: env.AGONES_CA ?? '/etc/allocator/ca.crt',
    addressTemplate: env.GAME_ADDRESS_TEMPLATE ?? 'ws://{address}:{port}',
  };
}

export function fillAddress(
  template: string,
  v: { address: string; port: number; name: string; region: string },
): string {
  return template
    .replace('{address}', v.address)
    .replace('{port}', String(v.port))
    .replace('{name}', v.name)
    .replace('{region}', v.region);
}

export class AgonesAllocator implements Allocator {
  constructor(private readonly cfg: AgonesAllocatorConfig) {}

  async allocate(region: string): Promise<{ id: string; address: string } | null> {
    const base = this.cfg.urls[region];
    if (!base) return null;
    const body = JSON.stringify({
      namespace: this.cfg.namespace,
      gameServerSelectors: [{ matchLabels: { 'agones.dev/fleet': this.cfg.fleet(region) } }],
    });
    const res = await new Promise<{ status: number; text: string }>((resolve, reject) => {
      const u = new URL('/gameserverallocation', base);
      const r = request(
        u,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          },
          cert: readFileSync(this.cfg.certFile),
          key: readFileSync(this.cfg.keyFile),
          ca: readFileSync(this.cfg.caFile),
          timeout: 5000,
        },
        (resp) => {
          let text = '';
          resp.setEncoding('utf8');
          resp.on('data', (d: string) => (text += d));
          resp.on('end', () => resolve({ status: resp.statusCode ?? 0, text }));
        },
      );
      r.on('timeout', () => r.destroy(new Error('allocator timed out')));
      r.on('error', reject);
      r.end(body);
    });
    // Agones answers an allocation with no Ready server as an error status.
    if (res.status !== 200) return null;
    const a = JSON.parse(res.text) as AllocationResponse;
    if (!a.gameServerName) return null;
    const port = a.ports.find((p) => p.name === 'default')?.port ?? a.ports[0]?.port ?? 7777;
    return {
      id: a.gameServerName,
      address: fillAddress(this.cfg.addressTemplate, {
        address: a.address,
        port,
        name: a.gameServerName,
        region,
      }),
    };
  }
}
