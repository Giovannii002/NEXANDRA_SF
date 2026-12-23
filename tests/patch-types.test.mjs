import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, createPatchRepo, refused } from "./patch-helpers.mjs";

test("un REFACTOR no toca las pruebas que ya existen", (t) => {
	const repo = createPatchRepo(t);
	accepted(repo.patch("start", "REFACTOR", "orden"));
	repo.write("total.js", "sumar;\n");
	repo.write("nueva.test.js", "nueva;\n");
	repo.write("total.test.js", "cambiada;\n");
	repo.commit();
	repo.approve();
	const result = repo.publish();
	refused(result, /no modifica las pruebas[\s\S]*total\.test\.js/);
	assert.doesNotMatch(result.out, /nueva\.test\.js/);
	repo.write("total.test.js", "vieja;\n");
	repo.commit();
	repo.approve();
	accepted(repo.publish());
	assert.equal(repo.hub().prs[0].title, "REFACTOR: Total incorrecto");
	accepted(repo.patch("merge"));
	accepted(repo.patch("clean"));
});

test("un CHORE solo se fusiona sin la persona si es documentación", (t) => {
	const repo = createPatchRepo(t, { config: { rules: { always: ["reglas.md"] } }, files: { "reglas.md": "# Reglas\n" } });
	accepted(repo.patch("start", "CHORE", "notas"));
	refused(repo.publish(), /no tiene cambios/);
	refused(repo.patch("result", "validar", "aprobado"), /no lleva esta revisión/);
	for (const file of ["paquete.json", "reglas.md"]) {
		repo.write(file, "otra\n");
		repo.commit();
		accepted(repo.publish());
		refused(repo.patch("merge"), /algo más que documentación/);
		assert.deepEqual(repo.hub().prs[0].labels, ["needs-human"]);
		repo.git("reset", "-q", "--hard", "HEAD~1");
		repo.git("push", "-q", "--force", "origin", "HEAD:CHORE/notas");
	}
	repo.write("notas.md", "# Otras\n");
	repo.commit();
	accepted(repo.publish());
	accepted(repo.patch("merge"));
	accepted(repo.patch("clean"));
});
