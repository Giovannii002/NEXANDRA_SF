import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
console.log(`NEXANDRA-SCRIPT-OK root=${root} cwd=${process.cwd()} node=${process.version}`);
