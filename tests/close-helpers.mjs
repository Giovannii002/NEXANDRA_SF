import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MINOR, openRepo, repoAt, SPEC } from "./helpers.mjs";

export const BRANCH = "FEATURE/43-exportar-reporte";
export const PRIVATE = ".nexandra/private/43.md";
export const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
export const accepted = ({ code, out }) => assert.equal(code, 0, out);

export const published = (t, setup) => {
	const repo = setup(t);
	accepted(repo.close("publish", "43"));
	return repo;
};

// Prepara una vez por archivo una spec revisada y con su memoria al día; cada prueba usa una copia.
export const prepare = (t, { config, spec = MINOR, findings = "", detail = "" } = {}) => {
	const seed = repoAt(t, "reviewing", {
		spec: spec.replace("## Revisión\n", `## Revisión\n${findings}`),
		config: { branches: { integration: "dev", production: "main" }, commands: { test: "node prueba.cjs" }, merge: { auto: true }, ...config },
		files: { "prueba.cjs": "", "base.txt": "1\n2\n3\n4\n5\n6\n7\n", ".gitignore": ".nexandra/private/\n" },
	});
	if (detail) seed.write(PRIVATE, detail);
	for (const args of [["validar", "aprobado"], ["seguridad", "aprobado"]]) accepted(seed.state("result", "43", ...args));
	accepted(seed.state("pass", "43"));
	seed.write("specs/current/reportes.md", "# Reportes\n\n- Se exportan en CSV (43/R-01).\n");
	seed.commit("memoria");

	return (test) => {
		const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-"));
		test.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
		const origin = path.join(folder, "origin.git");
		fs.cpSync(seed.root, path.join(folder, "repo"), { recursive: true });
		execFileSync("git", ["clone", "-q", "--bare", seed.root, origin], { stdio: "ignore" });
		const repo = openRepo(path.join(folder, "repo"));
		repo.git("-C", origin, "symbolic-ref", "HEAD", "refs/heads/dev");
		repo.git("-C", origin, "update-ref", "-d", `refs/heads/${BRANCH}`);
		repo.git("remote", "add", "origin", origin);
		const db = path.join(folder, "gh.json");
		const save = (data) => fs.writeFileSync(db, JSON.stringify(data));
		save({ next: 44, issues: { 43: { title: "Exportar", body: "", state: "OPEN" } } });
		repo.env = { NEXANDRA_GH: fileURLToPath(new URL("./fake-gh.mjs", import.meta.url)), FAKE_GH_DB: db };
		return Object.assign(repo, {
			origin,
			close: (...args) => repo.run("close", ...args),
			hub: () => JSON.parse(fs.readFileSync(db, "utf8")),
			setHub: (change) => save({ ...repo.hub(), ...change }),
			setPr: (change) => repo.setHub({ prs: repo.hub().prs.map((pr) => ({ ...pr, ...change })) }),
			remoteHas: (branch) => repo.git("ls-remote", "origin", `refs/heads/${branch}`) !== "",
			// Otro cambio entra a integración mientras este se revisaba.
			advance: (name, content) => {
				repo.git("switch", "-q", "dev");
				repo.write(name, content);
				repo.commit("otro cambio");
				repo.git("push", "-q", "origin", "dev");
				repo.git("switch", "-q", BRANCH);
			},
		});
	};
};
export { SPEC };
