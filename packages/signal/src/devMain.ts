import { startDevSignal } from './dev.js';

const s = await startDevSignal(Number(process.env.PORT ?? 8788));
console.log(`signalling relay (dev) on ws://localhost:${s.port}`);
