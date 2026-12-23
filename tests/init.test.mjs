import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRepo } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);
const push = (repo, ...args) => spawnSync("git", ["push", ...args], { cwd: repo.root, encoding: "utf8" });

const withRemote = (t, repo) => {
	const remote = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-remote-"));
	t.after(() => fs.rmSync(remote, { recursive: true, force: true, maxRetries: 5 }));
	repo.git("init", "-q", "--bare", remote);
	repo.git("remote", "add", "origin", remote);
};

test("detect informa ramas y no cambia nada", (t) => {
	const repo = createRepo(t);
	repo.git("branch", "main");
	repo.git("branch", "feature/vieja");
	// Sin esto se consultaría al `gh` de la computadora, por la red.
	repo.env = { NEXANDRA_GH: fileURLToPath(new URL("./fake-gh.mjs", import.meta.url)), FAKE_GH_DB: path.join(repo.root, ".git", "gh.json") };
	const result = repo.run("init", "detect");
	accepted(result);
	const data = JSON.parse(result.out);
	assert.equal(data.configured, true);
	assert.deepEqual(data.branches.all.sort(), ["dev", "feature/vieja", "main"]);
	assert.deepEqual(data.branches.conflicting, ["feature/vieja"]);
	assert.deepEqual([data.github.remote, data.github.repo], [false, null]);
	assert.deepEqual(data.hooks, { installed: false, foreign: false });
	assert.equal(repo.git("status", "--porcelain"), "");
});

test("detect se rechaza fuera de un repositorio", (t) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-sin-git-"));
	t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
	const script = fileURLToPath(new URL("../plugins/nexandra/scripts/init.mjs", import.meta.url));
	const { status, stderr } = spawnSync(process.execPath, [script, "detect"], { cwd: folder, encoding: "utf8" });
	assert.equal(status, 1);
	assert.match(stderr, /No hay un repositorio git/);
});

test("apply crea lo que falta y repetirlo no cambia nada", (t) => {
	const repo = createRepo(t);
	repo.write(".gitignore", "node_modules");
	accepted(repo.run("init", "apply"));
	assert.equal(repo.read(".gitignore"), "node_modules\n.nexandra/private/\n");
	repo.write("specs/lessons.md", "# Lecciones\n\n- Una propia.\n");
	repo.commit();
	const again = repo.run("init", "apply");
	accepted(again);
	assert.match(again.out, /Ya existía: specs\/lessons\.md\nYa ignorado/);
	assert.equal(repo.git("status", "--porcelain"), "");
	assert.equal(repo.run("state", "status").out.trim(), "No hay specs.");
});

test("apply valida la configuración antes de crear nada", (t) => {
	const valid = { version: 1, branches: { integration: "dev" }, commands: { test: "true" } };
	const cases = [
		[{ ...valid, merge: { automatic: true } }, /campo desconocido "merge\.automatic"/],
		[{ ...valid, merge: { auto: "sí" } }, /merge\.auto debe ser true o false/],
		[{ ...valid, branches: { integration: "dev; rm -rf x" } }, /branches\.integration no es un nombre/],
		[{ ...valid, branches: "dev" }, /branches debe ser un objeto/],
		[{ ...valid, commands: { test: " " } }, /commands\.test debe ser un comando/],
		[{ ...valid, rules: { always: "AGENTS.md" } }, /debe ser una lista/],
		[{ ...valid, rules: { always: ["NO-EXISTE.md"] } }, /no existe la regla NO-EXISTE\.md/],
		[[], /debe ser un objeto/],
	];
	const repo = createRepo(t);
	for (const [config, pattern] of cases) {
		repo.write("nexandra.json", JSON.stringify(config));
		refused(repo.run("init", "apply"), pattern);
		assert.equal(repo.exists("specs"), false);
	}
});

test("el hook bloquea integración y producción, y permite lo demás", (t) => {
	const repo = createRepo(t, { branches: { integration: "dev", production: "main" } });
	withRemote(t, repo);
	repo.git("branch", "main");
	accepted(repo.run("init", "apply", "--hook"));
	assert.equal(push(repo, "origin", "dev", "main").status, 0, "crear las ramas en el remoto");
	repo.commit();
	const blocked = push(repo, "origin", "dev");
	assert.notEqual(blocked.status, 0);
	assert.match(blocked.stderr, /push directo a 'dev' bloqueado/);
	assert.match(push(repo, "origin", "dev:main").stderr, /push directo a 'main' bloqueado/);
	assert.match(push(repo, "origin", ":main").stderr, /push directo a 'main' bloqueado/);
	assert.equal(push(repo, "origin", "dev:FEATURE/43-x").status, 0);
	assert.equal(JSON.parse(repo.run("init", "detect").out).hooks.installed, true);
});

test("apply no reemplaza hooks existentes", (t) => {
	const own = createRepo(t);
	own.write(".git/hooks/pre-push", "#!/bin/sh\nexit 0\n");
	assert.match(own.run("init", "apply", "--hook").out, /Pendiente: ya hay hooks/);
	assert.equal(own.read(".git/hooks/pre-push"), "#!/bin/sh\nexit 0\n");

	const husky = createRepo(t);
	husky.git("config", "core.hooksPath", ".husky");
	assert.match(husky.run("init", "apply", "--hook").out, /Pendiente: ya hay hooks/);
	assert.equal(husky.exists(".husky"), false);
});

test("sin GitHub, la etiqueta queda pendiente y lo demás se aplica", (t) => {
	const repo = createRepo(t);
	const result = repo.run("init", "apply", "--label");
	accepted(result);
	assert.match(result.out, /Creado: specs\/lessons\.md[\s\S]*Pendiente: no se pudo crear la etiqueta/);
});

test("un comando mal escrito sale con 2", (t) => {
	const repo = createRepo(t);
	for (const args of [[], ["otro"], ["detect", "--hook"], ["apply", "--todo"]]) assert.equal(repo.run("init", ...args).code, 2);
});
