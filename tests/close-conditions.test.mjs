import assert from "node:assert/strict";
import { after, test } from "node:test";
import { prepare, published, refused } from "./close-helpers.mjs";

const setup = prepare({ after });

test("merge deja el PR a la persona si algo de GitHub no está bien", (t) => {
	const repo = published(t, setup);
	const [original] = repo.hub().prs;
	for (const [change, pattern] of [
		[{ statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }, { status: "COMPLETED", conclusion: "FAILURE" }] }, /comprobaciones del PR que fallan/],
		[{ statusCheckRollup: [{ state: "ERROR" }] }, /comprobaciones del PR que fallan/],
		[{ mergeable: "CONFLICTING" }, /tiene conflictos/],
		[{ isDraft: true }, /es un borrador/],
		[{ mergeStateStatus: "BLOCKED" }, /GitHub no permite la fusión \(BLOCKED\)/],
		[{ baseRefName: "main" }, /va a "main", no a "dev"/],
	]) {
		repo.setPr({ ...original, headRefOid: undefined, ...change });
		refused(repo.close("merge", "43"), pattern);
	}
	assert.deepEqual(repo.hub().issues[43].labels, ["needs-human"]);
	assert.equal(repo.hub().prs[0].state, "OPEN");
});
