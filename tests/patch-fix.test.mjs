import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, fixed, refused } from "./patch-helpers.mjs";

test("un FIX exige su prueba y va de principio a fin", (t) => {
	const repo = fixed(t);
	repo.write("suma.test.js", 'test("#77 · otra cosa");\n');
	repo.commit();
	repo.approve();
	refused(repo.publish(), /Falta la prueba que reproduce el error/);
	repo.git("reset", "-q", "--hard", "HEAD~1");
	repo.approve();
	accepted(repo.publish());
	const [pr] = repo.hub().prs;
	assert.equal(pr.title, "FIX: #7 · Total incorrecto");
	assert.equal(pr.baseRefName, "dev");
	assert.match(pr.body, /Closes #7/);
	accepted(repo.patch("merge"));
	accepted(repo.patch("clean"));
	assert.equal(repo.git("branch", "--show-current"), "dev");
	assert.equal(repo.remoteHas("FIX/7-total"), false);
	assert.equal(repo.hub().issues[7].state, "CLOSED");
	assert.equal(repo.exists(".nexandra/private/FIX-7-total.json"), false);
	assert.match(repo.patch("status").out, /No hay parches/);
});

test("un cambio sensible o con un riesgo aceptado queda para la persona", (t) => {
	const repo = fixed(t);
	repo.write(".nexandra/private/FIX-7-total.md", "## H-01 · baja · aceptado\n\nDetalle.\n");
	repo.approve();
	accepted(repo.publish({ sensitive: "true" }));
	const { out } = repo.patch("merge");
	assert.match(out, /es sensible/);
	assert.match(out, /Se aceptaron riesgos/);
	assert.deepEqual(repo.hub().issues[7].labels, ["needs-human"]);
	assert.equal(repo.publish({ sensitive: "quizá" }).code, 2);
});
