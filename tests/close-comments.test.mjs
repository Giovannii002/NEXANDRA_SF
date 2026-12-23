import { after, test } from "node:test";
import { accepted, prepare, published, refused } from "./close-helpers.mjs";

const setup = prepare({ after });

test("cualquier comentario o revisión de una persona detiene la fusión", (t) => {
	const repo = published(t, setup);
	const list = (...nodes) => ({ totalCount: nodes.length, nodes });
	const person = { __typename: "User" };
	for (const talk of [
		{ reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [{ isResolved: false }] } },
		{ reviewThreads: { pageInfo: { hasNextPage: true }, nodes: [] } },
		{ comments: list({ isMinimized: false, author: person }) },
		{ reviews: list({ body: "Falta algo", author: person }) },
		{ latestReviews: list({ state: "CHANGES_REQUESTED" }) },
	]) {
		repo.setHub({ talk });
		refused(repo.close("merge", "43"), /comentarios o revisiones sin resolver/);
	}
	repo.setHub({ talk: { comments: list({ isMinimized: false, author: { __typename: "Bot" } }, { isMinimized: true, author: person }), reviews: list({ body: "", author: person }) } });
	accepted(repo.close("merge", "43"));
});
