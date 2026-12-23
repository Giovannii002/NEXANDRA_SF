import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = (name) => fileURLToPath(new URL(`../plugins/nexandra/scripts/${name}.mjs`, import.meta.url));

export const MINOR = `---
status: draft
size: minor
sensitive: false
---
# Exportar reporte

## Objetivo

Exportar el reporte a CSV.

## Alcance

Solo el reporte mensual.

## Reglas

- **R-01 · Formato.** Sale en CSV.
- **R-02 · Vacío.** Sin datos, responde un error.

## Decisiones

- **D-01 · CSV.** Es lo que usa el cliente.

## Tareas

- [ ] **T-01 · Exportar** (R-01)
- [ ] **T-02 · Error sin datos** (R-02)

## Revisión
`;

export const FULL = MINOR.replace("size: minor", "size: full")
	.replace("## Reglas", "## Flujo\n\n1. La persona pide el reporte.\n\n## Reglas")
	.replace("## Decisiones", "## Riesgos\n\nNinguno especial.\n\n## Decisiones");

export const openRepo = (root) => {
	const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
	const file = (name) => path.join(root, name);
	const repo = {
		root,
		git,
		read: (name) => fs.readFileSync(file(name), "utf8"),
		exists: (name) => fs.existsSync(file(name)),
		write: (name, content) => {
			fs.mkdirSync(path.dirname(file(name)), { recursive: true });
			fs.writeFileSync(file(name), content);
		},
		// Falla si el texto no está: una edición que no hace nada daría una prueba falsa.
		edit: (name, from, to) => {
			const text = repo.read(name);
			if (!text.includes(from)) throw new Error(`No está en ${name}: ${from}`);
			repo.write(name, text.replace(from, () => to));
		},
		commit: (message = "cambio") => {
			git("add", "-A");
			git("commit", "-q", "--allow-empty", "-m", message);
		},
		run: (name, ...args) => {
			const { status, stdout, stderr } = spawnSync(process.execPath, [script(name), ...args], { cwd: root, encoding: "utf8", env: { ...process.env, ...repo.env } });
			return { code: status, out: stdout + stderr };
		},
		state: (...args) => repo.run("state", ...args),
	};
	return repo;
};

export const createRepo = (t, config = {}, files = {}) => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
	const repo = openRepo(root);
	const { git } = repo;
	git("init", "-q", "-b", "dev");
	git("config", "user.name", "Prueba");
	git("config", "user.email", "prueba@example.com");
	git("config", "core.autocrlf", "false");
	git("config", "commit.gpgsign", "false");
	for (const [name, content] of Object.entries(files)) repo.write(name, content);
	repo.write("nexandra.json", JSON.stringify({ version: 1, branches: { integration: "dev" }, commands: { test: "true" }, ...config }));
	repo.commit("inicio");
	return repo;
};

export const SPEC = "specs/43-exportar-reporte.md";

const steps = [
	["approved", (repo) => repo.state("approve", "exportar-reporte", "--issue", "43")],
	["executing", (repo) => repo.state("start", "43")],
	["reviewing", (repo) => {
		repo.write("reporte.test.js", 'test("43/R-01 · csv");\ntest("43/R-02 · vacío");\n');
		repo.write(SPEC, repo.read(SPEC).replaceAll("- [ ]", "- [x]"));
		repo.commit();
		const result = repo.state("review", "43");
		repo.commit();
		return result;
	}],
];

export const repoAt = (t, target, { spec = MINOR, config, files } = {}) => {
	const repo = createRepo(t, config, files);
	repo.write("specs/exportar-reporte.md", spec);
	for (const [status, run] of target === "draft" ? [] : steps) {
		const { code, out } = run(repo);
		if (code !== 0) throw new Error(`No llegó a ${status}: ${out}`);
		if (status === target) break;
	}
	return repo;
};
