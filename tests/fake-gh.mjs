// Sustituto de `gh` para las pruebas: guarda issues y PR en FAKE_GH_DB, y fusiona de verdad en el remoto.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const file = process.env.FAKE_GH_DB;
const db = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { next: 43, issues: {} };
const [area, action, ...rest] = process.argv.slice(2);
const flag = (name) => rest[rest.indexOf(name) + 1];
const url = (number, kind = "issues") => `https://github.com/demo/demo/${kind}/${number}`;
const fail = (message) => {
	console.error(message);
	process.exit(1);
};
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const headOf = (pr) => pr.headRefOid ?? git("ls-remote", "origin", `refs/heads/${pr.headRefName}`).split(/\s/)[0];
const findPr = () => db.prs.find(({ number }) => String(number) === rest[0]) ?? fail("PR no encontrado");
db.prs ??= [];
if (process.env.FAKE_GH_FAIL) fail("sin conexión");

if (area === "issue" && action === "create") {
	const number = db.next;
	db.next += 1;
	db.issues[number] = { title: flag("--title"), body: fs.readFileSync(flag("--body-file"), "utf8"), state: "OPEN" };
	console.log(url(number));
} else if (area === "issue" && ["view", "edit"].includes(action)) {
	const issue = db.issues[rest[0]] ?? fail("no encontrado");
	if (action === "view") console.log(JSON.stringify({ body: issue.body, state: issue.state, url: url(rest[0], issue.kind) }));
	else if (rest.includes("--body-file")) issue.body = fs.readFileSync(flag("--body-file"), "utf8");
	else if (rest.includes("--add-label")) issue.labels = [flag("--add-label")];
	else issue.labels = [];
} else if (area === "issue" && action === "comment") {
	(db.issues[rest[0]].comments ??= []).push(flag("--body"));
} else if (area === "issue" && action === "close") {
	db.issues[rest[0]].state = "CLOSED";
} else if (area === "pr" && action === "list") {
	console.log(JSON.stringify(db.prs.filter((pr) => pr.headRefName === flag("--head")).map((pr) => ({ ...pr, headRefOid: headOf(pr) }))));
} else if (area === "pr" && action === "create") {
	const number = 100 + db.prs.length;
	db.prs.push({
		number, url: url(number, "pull"), state: "OPEN", isDraft: false, isCrossRepository: false, baseRefName: flag("--base"), headRefName: flag("--head"),
		title: flag("--title"), body: fs.readFileSync(flag("--body-file"), "utf8"), updatedAt: "2026-01-01T00:00:00Z",
		mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }], ...db.prDefaults,
	});
	console.log(url(number, "pull"));
} else if (area === "pr" && action === "edit") {
	if (rest.includes("--add-label")) findPr().labels = [flag("--add-label")];
	else findPr().body = fs.readFileSync(flag("--body-file"), "utf8");
} else if (area === "pr" && action === "merge") {
	const pr = findPr();
	const head = headOf(pr);
	if (flag("--match-head-commit") !== head || !rest.includes("--merge")) fail("no coincide");
	const origin = git("remote", "get-url", "origin");
	const base = git("-C", origin, "rev-parse", `refs/heads/${pr.baseRefName}`);
	const tree = git("-C", origin, "merge-tree", "--write-tree", base, head);
	const commit = git("-C", origin, "-c", "user.name=GitHub", "-c", "user.email=gh@example.com", "commit-tree", tree, "-p", base, "-p", head, "-m", "Merge");
	git("-C", origin, "update-ref", `refs/heads/${pr.baseRefName}`, commit);
	Object.assign(pr, { state: "MERGED", headRefOid: head });
} else if (area === "api" && action === "graphql") {
	const none = { totalCount: 0, nodes: [] };
	console.log(JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] }, comments: none, reviews: none, latestReviews: none, ...db.talk } } } }));
} else fail(`fake-gh: ${process.argv.slice(2).join(" ")}`);
fs.writeFileSync(file, JSON.stringify(db));
