import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, createPatchRepo, FIX_TEST, refused } from "./patch-helpers.mjs";

const BRANCH = "HOTFIX/7-caido";
const inProduction = (t) => {
	const repo = createPatchRepo(t);
	accepted(repo.patch("start", "HOTFIX", "caido", "--issue", "7"));
	repo.write("total.js", "suma + 1;\n");
	repo.write("suma.test.js", FIX_TEST);
	repo.commit("arreglo");
	repo.approve();
	accepted(repo.publish());
	return repo;
};
// La persona fusiona el PR a producción.
const mergeByPerson = (repo) => {
	const head = repo.git("rev-parse", "HEAD");
	repo.git("push", "-q", "origin", "HEAD:main");
	repo.setHub({ prs: repo.hub().prs.map((pr) => ({ ...pr, state: "MERGED", headRefOid: head })) });
};

test("un HOTFIX lo fusiona la persona en producción y después va a integración", (t) => {
	const repo = inProduction(t);
	const [pr] = repo.hub().prs;
	assert.equal(pr.baseRefName, "main");
	assert.doesNotMatch(pr.body, /Closes/);
	refused(repo.patch("merge"), /destino es la de producción/);
	refused(repo.patch("port"), /no está fusionado/);
	mergeByPerson(repo);
	refused(repo.patch("merge"), /Sigue port/);
	refused(repo.patch("clean"), /Falta llevar/);
	repo.advance("dev", "otro.js", "1;\n");
	accepted(repo.patch("port"));
	assert.equal(repo.git("branch", "--show-current"), `${BRANCH}-integracion`);
	accepted(repo.publish());
	assert.equal(repo.hub().prs[1].baseRefName, "dev");
	assert.match(repo.hub().prs[1].body, /Closes #7/);
	accepted(repo.patch("merge"));
	accepted(repo.patch("clean"));
	for (const branch of [BRANCH, `${BRANCH}-integracion`]) {
		assert.equal(repo.remoteHas(branch), false);
		assert.equal(repo.git("branch", "--list", branch), "");
	}
	assert.equal(repo.hub().issues[7].state, "CLOSED");
});

test("un conflicto al llevarlo a integración obliga a revisar otra vez", (t) => {
	const repo = inProduction(t);
	mergeByPerson(repo);
	repo.advance("dev", "total.js", "resta;\n");
	refused(repo.patch("port"), /Resolver los conflictos/);
	repo.write("total.js", "resta + 1;\n");
	repo.commit("resuelto");
	refused(repo.publish(), /cambió después de la revisión[\s\S]*total\.js/);
	repo.approve();
	accepted(repo.publish());
});
