import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCommand } from "./command.mjs";
import { Refusal } from "./project.mjs";

// NEXANDRA_GH permite que las pruebas sustituyan `gh` por un script de Node.
export const gh = (root, ...args) => {
	const fake = process.env.NEXANDRA_GH;
	const [program, prefix] = fake ? [process.execPath, [fake]] : ["gh", []];
	const { status, error, out, err } = runCommand(program, [...prefix, ...args], { cwd: root, timeout: 30_000 });
	return { ok: status === 0, missing: error === "ENOENT", out: status === 0 ? out : err || error || "sin respuesta" };
};

export const callGh = (root, ...args) => {
	const result = gh(root, ...args);
	if (!result.ok) throw new Refusal(result.missing ? "No se encontró gh." : `GitHub: ${result.out}`);
	return result.out;
};

const START = "<!-- nexandra:inicio -->";
const END = "<!-- nexandra:fin -->";

// Evita que un "@nombre" escrito en la spec notifique a alguien en GitHub.
export const quiet = (text) => text.replace(/(^|[^\w`])@(?=\w)/g, "$1@\u200B");

export const wrapSummary = (lines) => quiet([START, ...lines, END].join("\n"));

// Pone el resumen en su sitio y conserva el texto que haya escrito la persona.
export const mergeSummary = (body, summary) => {
	const text = body.replace(/\r\n/g, "\n");
	const start = text.indexOf(START);
	const end = text.indexOf(END);
	if (start >= 0 && end > start) return text.slice(0, start) + summary + text.slice(end + END.length);
	return text.trim() ? `${text.trimEnd()}\n\n${summary}` : summary;
};

export const withBodyFile = (body, action) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-issue-"));
	try {
		const file = path.join(folder, "body.md");
		fs.writeFileSync(file, body);
		return action(file);
	} finally {
		fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
	}
};

export const openIssue = (root, number) => {
	const issue = JSON.parse(callGh(root, "issue", "view", number, "--json", "body,state,url"));
	// `gh issue view` también acepta números de PR.
	if (!/\/issues\/\d+$/.test(issue.url)) throw new Refusal(`El número ${number} no es un issue.`);
	if (issue.state !== "OPEN") throw new Refusal(`El issue ${number} está cerrado.`);
	return issue;
};

export const createIssue = (root, title, body) => {
	const url = withBodyFile(body, (file) => callGh(root, "issue", "create", "--title", quiet(title), "--body-file", file)).split("\n").at(-1);
	const number = url.match(/\/issues\/(\d+)$/)?.[1];
	if (!number) throw new Refusal(`GitHub no devolvió el número del issue: ${url}`);
	return { number, url };
};
