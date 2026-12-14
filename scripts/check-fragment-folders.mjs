// A folder of apps/web/src/fragments holds a few files that each say what they are, so a reader finds a part by the name
// of its file: more than 8 files besides the tests fails `pnpm lint`. A part used in one file stays in that file.
import console from 'node:console';
import { readdirSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../apps/web/src/fragments/', import.meta.url));
const MAX_FILES = 8;

const crowded = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((dir) => ({
    name: dir.name,
    files: readdirSync(ROOT + dir.name, { withFileTypes: true }).filter((file) => file.isFile() && !/\.test\.tsx?$/.test(file.name)).length,
  }))
  .filter((dir) => dir.files > MAX_FILES);

for (const dir of crowded) {
  console.error(`fragments/${dir.name}: ${dir.files} files; at most ${MAX_FILES} besides the tests, each saying what it is; keep a part used in one file inside that file`);
}
process.exitCode = crowded.length > 0 ? 1 : 0;
