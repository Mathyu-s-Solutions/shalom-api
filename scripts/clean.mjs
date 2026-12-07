// Borra dist antes de compilar (sin depender de rm, para que funcione en Windows).
import { rmSync } from 'node:fs';
rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
