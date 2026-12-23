import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, createPatchRepo, refused } from "./patch-helpers.mjs";

test("start crea la rama desde su base, y el issue si no existe", (t) => {
	const repo = createPatchRepo(t);
	const { code, out } = repo.patch("start", "FIX", "total", "--title", "Total mal", "--body-file", repo.body("Avisa @ana: suma mal."));
	assert.equal(code, 0, out);
	assert.equal(repo.git("branch", "--show-current"), "FIX/51-total");
	assert.equal(repo.hub().issues[51].title, "Total mal");
	assert.doesNotMatch(repo.hub().issues[51].body, /@ana/);

	repo.advance("main", "solo-main.js", "1;\n");
	accepted(repo.patch("start", "HOTFIX", "caido", "--issue", "7"));
	assert.equal(repo.exists("solo-main.js"), true);
	accepted(repo.patch("start", "CHORE", "notas"));
	assert.equal(repo.exists("solo-main.js"), false);
	assert.match(repo.patch("status").out, /CHORE\/notas · rama actual[\s\S]*FIX\/51-total\n {2}Validar: pendiente/);
});

test("start rechaza lo que no puede empezar", (t) => {
	const repo = createPatchRepo(t);
	refused(repo.patch("start", "FIX", "total", "--issue", "8"), /está cerrado/);
	refused(repo.patch("start", "CHORE", "Con Espacios"), /minúsculas/);
	refused(repo.patch("start", "HOTFIX", "x-integracion", "--issue", "7"), /no terminar en/);
	assert.equal(repo.patch("start", "FIX", "total").code, 2);
	assert.equal(repo.patch("start", "CHORE", "notas", "--issue", "7").code, 2);
	assert.equal(repo.patch("start", "FEATURE", "notas").code, 2);
	repo.write("ajeno.js", "1;\n");
	refused(repo.patch("start", "CHORE", "notas"), /cambios sin commit/);
	repo.commit("sin subir");
	const result = repo.patch("start", "FIX", "total", "--title", "Total", "--body-file", repo.body("Suma mal."));
	refused(result, /commits que no están en origin/);
	assert.match(result.out, /repetir con --issue 51/);
	refused(repo.patch("correct"), /no es una rama de sdd-patch/);
});

test("un HOTFIX exige una rama de producción", (t) => {
	const repo = createPatchRepo(t, { config: { branches: { integration: "dev" } } });
	refused(repo.patch("start", "HOTFIX", "caido", "--issue", "7"), /necesita branches\.production/);
});
