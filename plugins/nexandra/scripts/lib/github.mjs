import { runCommand } from "./command.mjs";

// NEXANDRA_GH permite que las pruebas sustituyan `gh` por un script de Node.
export const gh = (root, ...args) => {
	const fake = process.env.NEXANDRA_GH;
	const [program, prefix] = fake ? [process.execPath, [fake]] : ["gh", []];
	const { status, error, out, err } = runCommand(program, [...prefix, ...args], { cwd: root, timeout: 30_000 });
	return { ok: status === 0, missing: error === "ENOENT", out: status === 0 ? out : err || error || "sin respuesta" };
};
