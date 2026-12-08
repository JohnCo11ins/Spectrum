// Runs the dedicated server (watch mode) and the client dev server together.
import { spawn } from 'node:child_process';

// `npm run range`: the same, with the server as a weapon and vehicle test range.
if (process.argv.includes('--range')) process.env.RANGE = '1';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const procs = [
  spawn(npm, ['run', 'dev', '-w', '@spectrum/server'], { stdio: 'inherit' }),
  spawn(npm, ['run', 'dev', '-w', '@spectrum/client'], { stdio: 'inherit' }),
  // The invite relay for matches hosted in a browser (Host a match).
  spawn(npm, ['run', 'dev', '-w', '@spectrum/signal'], { stdio: 'inherit' }),
];
const stop = () => procs.forEach((p) => p.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
procs.forEach((p) => p.on('exit', (code) => code && stop()));
console.log(
  `\n  Spectrum ${process.env.RANGE === '1' ? 'test range' : 'dev'}: open http://localhost:5173  (server ws://localhost:7777, invite relay ws://localhost:8788)\n`,
);
