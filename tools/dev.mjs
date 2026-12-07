// Runs the dedicated server (watch mode) and the client dev server together.
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const procs = [
  spawn(npm, ['run', 'dev', '-w', '@spectrum/server'], { stdio: 'inherit' }),
  spawn(npm, ['run', 'dev', '-w', '@spectrum/client'], { stdio: 'inherit' }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => code && stop()));
console.log('\n  Spectrum dev: open http://localhost:5173  (server ws://localhost:7777)\n');
