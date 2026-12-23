import assert from "node:assert/strict";
import { after, test } from "node:test";
import { accepted, BRANCH, prepare, published, refused } from "./close-helpers.mjs";

const setup = prepare({ after });

test("merge fusiona el PR si cumple todo", (t) => {
	const repo = setup(t);
	refused(repo.close("merge", "43"), /No hay un PR/);
	accepted(repo.close("publish", "43"));
	accepted(repo.close("merge", "43"));
	assert.equal(repo.hub().prs[0].state, "MERGED");
	assert.equal(repo.git("-C", repo.origin, "show", "dev:specs/current/reportes.md").includes("CSV"), true);
	assert.equal(repo.hub().issues[43].labels, undefined);
	refused(repo.close("merge", "43"), /ya está fusionado/);
});

test("merge exige que el PR tenga el commit probado", (t) => {
	const repo = published(t, setup);
	repo.write("specs/current/reportes.md", "# Otra cosa\n");
	repo.commit();
	refused(repo.close("merge", "43"), /no tiene el último commit probado/);
	repo.git("push", "-q", "origin", BRANCH);
	refused(repo.close("merge", "43"), /no tiene el último commit probado/);
	repo.advance("otro.js", "1;\n");
	refused(repo.close("merge", "43"), /Falta traer lo nuevo/);
});
