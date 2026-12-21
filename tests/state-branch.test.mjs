import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { repoAt, SPEC } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);
const BRANCH = "FEATURE/43-exportar-reporte";

const withRemote = (t, repo) => {
	const remote = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-remote-"));
	t.after(() => fs.rmSync(remote, { recursive: true, force: true, maxRetries: 5 }));
	repo.git("init", "-q", "--bare", remote);
	repo.git("remote", "add", "origin", remote);
	repo.git("push", "-q", "origin", "dev");
};

test("start crea la rama en mayúsculas aunque exista feature/", (t) => {
	const repo = repoAt(t, "approved");
	repo.git("branch", "feature/vieja");
	accepted(repo.state("start", "43"));
	assert.equal(repo.git("branch", "--show-current"), BRANCH);
	assert.deepEqual(repo.git("for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n").sort(), [BRANCH, "dev", "feature/vieja"].sort());
	assert.equal(repo.git("status", "--porcelain", "-uall"), `?? ${SPEC}`);
});

test("start no toca cambios ajenos", (t) => {
	const repo = repoAt(t, "approved");
	repo.write("pendiente.txt", "de la persona\n");
	refused(repo.state("start", "43"), /cambios ajenos a la spec sin commit:\s+\?\? pendiente\.txt/);
	assert.equal(repo.git("branch", "--show-current"), "dev");
	assert.match(repo.read(SPEC), /^status: approved$/m);
});

test("start parte de lo último de origin", (t) => {
	const repo = repoAt(t, "approved");
	withRemote(t, repo);
	const old = repo.git("rev-parse", "dev");
	const latest = repo.git("commit-tree", "dev^{tree}", "-p", "dev", "-m", "de otra persona");
	repo.git("push", "-q", "origin", `${latest}:refs/heads/dev`);
	accepted(repo.state("start", "43"));
	assert.equal(repo.git("rev-parse", "HEAD"), latest);
	assert.equal(repo.git("rev-parse", "dev"), old);
	assert.throws(() => repo.git("rev-parse", "--abbrev-ref", "@{upstream}"), "un push sin destino no debe ir a dev");
});

test("start se detiene si integración tiene commits sin subir", (t) => {
	const repo = repoAt(t, "approved");
	withRemote(t, repo);
	repo.git("commit", "-q", "--allow-empty", "-m", "local");
	refused(repo.state("start", "43"), /"dev" tiene commits que no están en origin/);
});

test("start exige que la configuración esté en integración y la rama no exista", (t) => {
	const repo = repoAt(t, "approved");
	repo.git("branch", BRANCH);
	refused(repo.state("start", "43"), /ya existe/);
	repo.git("branch", "-D", BRANCH);
	repo.git("rm", "-q", "--cached", "nexandra.json");
	repo.git("commit", "-q", "-m", "sin configuración");
	repo.write(".gitignore", "nexandra.json\n.gitignore\n");
	refused(repo.state("start", "43"), /nexandra\.json no está en "dev"/);
});
