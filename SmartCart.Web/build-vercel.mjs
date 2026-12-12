import { copyFile, mkdir } from 'node:fs/promises';

const output = new URL('./vercel-static/', import.meta.url);
await mkdir(output, { recursive: true });
await copyFile(new URL('./style.css', import.meta.url), new URL('style.css', output));
