import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { accepted } from "./close-helpers.mjs";
import { createRepo, openRepo } from "./helpers.mjs";

export { accepted, refused } from "./close-helpers.mjs";

// Proyecto con integración y producción en un remoto, sin specs.
export const createPatchRepo = (t, { config, files } = {}) => {
	const seed = createRepo(t, {
		branches: { integration: "dev", production: "main" }, commands: { test: "node prueba.cjs" }, merge: { auto: true }, ...config,
	}, { "prueba.cjs": "", "total.js": "suma;\n", "total.test.js": "vieja;\n", "notas.md": "# Notas\n", ".gitignore": ".nexandra/private/\n", ...files });
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-"));
	t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
	const origin = path.join(folder, "origin.git");
	execFileSync("git", ["clone", "-q", "--bare", seed.root, origin], { stdio: "ignore" });
	const repo = openRepo(seed.root);
	repo.git("-C", origin, "branch", "main", "dev");
	repo.git("remote", "add", "origin", origin);
	const db = path.join(folder, "gh.json");
	const body = path.join(folder, "cuerpo.md");
	const save = (data) => fs.writeFileSync(db, JSON.stringify(data));
	save({ next: 51, issues: { 7: { title: "Total", body: "", state: "OPEN" }, 8: { title: "Viejo", body: "", state: "CLOSED" } } });
	repo.env = { NEXANDRA_GH: fileURLToPath(new URL("./fake-gh.mjs", import.meta.url)), FAKE_GH_DB: db };
	return Object.assign(repo, {
		origin,
		patch: (...args) => repo.run("patch", ...args),
		hub: () => JSON.parse(fs.readFileSync(db, "utf8")),
		setHub: (change) => save({ ...repo.hub(), ...change }),
		body: (text) => {
			fs.writeFileSync(body, text);
			return body;
		},
		publish: ({ text = "Se corrige el total.", sensitive = "false" } = {}) => repo.patch("publish", "--title", "Total incorrecto", "--body-file", repo.body(text), "--sensitive", sensitive),
		approve: () => {
			for (const step of ["validar", "seguridad"]) accepted(repo.patch("result", step, "aprobado"));
		},
		remoteHas: (branch) => repo.git("ls-remote", "origin", `refs/heads/${branch}`) !== "",
		// Otro cambio entra a una rama del remoto.
		advance: (base, name, content) => {
			const current = repo.git("branch", "--show-current");
			repo.git("fetch", "-q", "origin", base);
			repo.git("switch", "-q", "--detach", `origin/${base}`);
			repo.write(name, content);
			repo.commit("otro cambio");
			repo.git("push", "-q", "origin", `HEAD:${base}`);
			repo.git("switch", "-q", current);
		},
	});
};

export const FIX_TEST = 'test("#7 · suma bien");\n';
export const fixed = (t, options) => {
	const repo = createPatchRepo(t, options);
	accepted(repo.patch("start", "FIX", "total", "--issue", "7"));
	repo.write("total.js", "suma + 1;\n");
	repo.write("suma.test.js", FIX_TEST);
	repo.commit("arreglo");
	return repo;
};
