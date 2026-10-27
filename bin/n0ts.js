#!/usr/bin/env node
import { main } from '../src/cli.js';

main(process.argv.slice(2)).catch((err) => {
  const message = err?.message || String(err);
  console.error(`\n  ✗ ${message}\n`);
  if (process.env.N0TS_DEBUG) console.error(err);
  process.exitCode = 1;
});
