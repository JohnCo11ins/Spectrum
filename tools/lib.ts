import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('..', import.meta.url).pathname;
export const ARTIFACTS = join(ROOT, 'artifacts');

export interface SpawnedServer {
  proc: ChildProcess;
  port: number;
  url: string;
  logs: string[];
  exited: Promise<number | null>;
}

/** Start the built headless server (dist/server.mjs) on an ephemeral port. */
export async function spawnServer(env: Record<string, string> = {}): Promise<SpawnedServer> {
  const entry = join(ROOT, 'packages/server/dist/server.mjs');
  const proc = spawn(process.execPath, ['--enable-source-maps', entry], {
    env: { ...process.env, PORT: '0', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs: string[] = [];
  const exited = new Promise<number | null>((r) => proc.on('exit', (code) => r(code)));
  const port = await new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start within 15 s')), 15000);
    const onLine = (chunk: Buffer) => {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        logs.push(line);
        try {
          const j = JSON.parse(line);
          if (j.msg === 'server started') {
            clearTimeout(timer);
            resolve(j.port);
          }
        } catch {
          /* non-JSON output */
        }
      }
    };
    proc.stdout!.on('data', onLine);
    proc.stderr!.on('data', (c: Buffer) => logs.push(c.toString()));
    void exited.then((code) =>
      reject(new Error(`server exited early with ${code}\n${logs.join('\n')}`)),
    );
  });
  return { proc, port, url: `ws://127.0.0.1:${port}`, logs, exited };
}

export function writeArtifact(name: string, data: unknown): string {
  mkdirSync(ARTIFACTS, { recursive: true });
  const path = join(ARTIFACTS, name);
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return path;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Checks {
  results: { name: string; pass: boolean; detail: string }[] = [];
  check(name: string, pass: boolean, detail = ''): void {
    this.results.push({ name, pass, detail });
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  }
  /** Reported, not judged (a figure another run gates). */
  info(name: string, detail: string): void {
    console.log(`INFO  ${name}  (${detail})`);
  }
  get ok(): boolean {
    return this.results.every((r) => r.pass);
  }
}
