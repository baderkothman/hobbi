// Writes dist/tokens.css from the compiled token module (run after tsc).
import { writeFileSync } from 'node:fs';
import { tokensCss } from '../dist/index.js';

writeFileSync(new URL('../dist/tokens.css', import.meta.url), tokensCss());
