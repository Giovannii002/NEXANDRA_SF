// Sustituto de `gh` para las pruebas: guarda los issues en FAKE_GH_DB.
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
} else fail(`fake-gh: ${process.argv.slice(2).join(" ")}`);
fs.writeFileSync(file, JSON.stringify(db));
