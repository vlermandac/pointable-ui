// Maintainer tool. Normal demo runs always read the packaged media.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { poster, bells, transit } from './artwork.mjs';

const dir = fileURLToPath(new URL('../skills/pointable-ui/demo/samples/', import.meta.url));
poster(join(dir, 'atacama.jpg'));
bells(join(dir, 'chimes.mp3'));
transit(dir);
execFileSync('python3', [fileURLToPath(new URL('./notebook.py', import.meta.url)), join(dir, 'transit.ipynb')]);
