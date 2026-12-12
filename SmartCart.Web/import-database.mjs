import { resolve } from 'node:path';
import { importLocalDatabase } from './database.mjs';

const [path, ...extra] = process.argv.slice(2);
try {
  if (extra.length) throw new Error('Usage: node import-database.mjs [path-to-smartcart.sqlite]');
  console.table(await importLocalDatabase(path ? resolve(path) : undefined));
} catch (error) {
  console.error('SmartCart database import failed:', error.message);
  process.exitCode = 1;
}
