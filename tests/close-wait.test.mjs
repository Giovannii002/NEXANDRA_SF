import assert from "node:assert/strict";
import { after, test } from "node:test";
import { accepted, BRANCH, prepare, published, refused } from "./close-helpers.mjs";

const setup = prepare({ after });

test("merge espera lo que aún no termina, sin avisar a la persona", (t) => {
	const repo = published(t, setup);
	for (const [change, pattern] of [
		[{ statusCheckRollup: [{ status: "IN_PROGRESS" }] }, /siguen corriendo/],
		[{ statusCheckRollup: [{ state: "PENDING" }] }, /siguen corriendo/],
		[{ statusCheckRollup: [], updatedAt: new Date().toISOString() }, /pueden tardar en aparecer/],
		[{ updatedAt: "2026-01-01T00:00:00Z", mergeable: "UNKNOWN" }, /aún calcula/],
	]) {
		repo.setPr(change);
		const result = repo.close("merge", "43");
		refused(result, pattern);
		assert.match(result.out, /Esperar y repetir merge/);
	}
	assert.equal(repo.hub().issues[43].labels, undefined);
	repo.setPr({ mergeable: "MERGEABLE", statusCheckRollup: [] });
	accepted(repo.close("merge", "43"));
});

test("clean espera la fusión, y después borra las ramas y cierra el issue", (t) => {
	const repo = published(t, setup);
	refused(repo.close("clean", "43"), /no está fusionado/);
	accepted(repo.close("merge", "43"));
	repo.git("commit", "-q", "--allow-empty", "-m", "trabajo sin subir");
	refused(repo.close("clean", "43"), /commits que no entraron en la fusión/);
	repo.git("reset", "-q", "--hard", "HEAD~1");
	const cleaned = repo.close("clean", "43");
	accepted(cleaned);
	assert.match(cleaned.out, /Rama remota borrada/);
	assert.equal(repo.git("branch", "--show-current"), "dev");
	assert.equal(repo.git("branch", "--list", BRANCH), "");
	assert.equal(repo.remoteHas(BRANCH), false);
	assert.equal(repo.exists("specs/current/reportes.md"), true);
	assert.equal(repo.hub().issues[43].state, "CLOSED");
	assert.match(repo.state("status", "43").out, /fusionada/);
	accepted(repo.close("clean", "43"));
});
