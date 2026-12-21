// Publica en GitHub el resumen de una spec: objetivo, alcance y tareas. Nunca reglas, riesgos ni hallazgos.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { refuseIf, runCli, UsageError } from "./lib/cli.mjs";
import { gh } from "./lib/github.mjs";
import { Refusal } from "./lib/project.mjs";
import { approvalProblems, contentOf, tasksOf } from "./lib/spec.mjs";
import { createProject } from "./lib/workspace.mjs";

const USAGE = `Uso: issue.mjs publish <spec> [--issue <n>]

     issue.mjs pause <spec> <motivo>
     issue.mjs resume <spec>

  publish crea el issue de la spec o actualiza el que ya tiene, y guarda su número en el encabezado.
  Con --issue usa uno existente: conserva su título y su texto, y agrega el resumen al final.
  pause marca la spec en pausa y lo avisa en el issue. El motivo es público. resume la quita.`;
const START = "<!-- nexandra:inicio -->";
const END = "<!-- nexandra:fin -->";

// Evita que un "@nombre" escrito en la spec notifique a alguien en GitHub.
const quiet = (text) => text.replace(/(^|[^\w`])@(?=\w)/g, "$1@\u200B");

const summaryOf = (spec) => quiet([
	START,
	"### Objetivo", "", contentOf(spec, "Objetivo"), "",
	"### Alcance", "", contentOf(spec, "Alcance"), "",
	"### Avance", "", ...tasksOf(spec).map(({ id, done, title }) => `- [${done ? "x" : " "}] ${id} · ${title}`), "",
	"La spec completa está en la carpeta `specs/`.",
	END,
].join("\n"));

const merged = (body, summary) => {
	const text = body.replace(/\r\n/g, "\n");
	const start = text.indexOf(START);
	const end = text.indexOf(END);
	if (start >= 0 && end > start) return text.slice(0, start) + summary + text.slice(end + END.length);
	return text.trim() ? `${text.trimEnd()}\n\n${summary}` : summary;
};

const withBodyFile = (body, action) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-issue-"));
	try {
		const file = path.join(folder, "body.md");
		fs.writeFileSync(file, body);
		return action(file);
	} finally {
		fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
	}
};

const publish = (id, requested) => {
	const project = createProject();
	const spec = project.load(id);
	if (spec.fields.status === "draft") refuseIf(approvalProblems(spec));
	const known = spec.fields.issue || spec.name.match(/^(\d+)-/)?.[1];
	if (requested !== undefined && !/^[1-9]\d*$/.test(requested)) throw new UsageError();
	if (requested && known && requested !== known) throw new Refusal(`La spec ya tiene el issue ${known}.`);
	const number = requested ?? known;
	const call = (...args) => {
		const result = gh(project.root, ...args);
		if (!result.ok) throw new Refusal(result.missing ? "No se encontró gh." : `GitHub: ${result.out}`);
		return result.out;
	};

	if (number) {
		if (project.listFiles().some((file) => file !== `${spec.name}.md` && file.startsWith(`${number}-`))) throw new Refusal(`Ya hay una spec con el issue ${number}.`);
		const issue = JSON.parse(call("issue", "view", number, "--json", "body,state,url"));
		// `gh issue view` también acepta números de PR.
		if (!/\/issues\/\d+$/.test(issue.url)) throw new Refusal(`El número ${number} no es un issue.`);
		if (issue.state !== "OPEN") throw new Refusal(`El issue ${number} está cerrado.`);
		withBodyFile(merged(issue.body, summaryOf(spec)), (file) => call("issue", "edit", number, "--body-file", file));
		if (!known) {
			spec.fields.issue = number;
			project.save(spec);
		}
		return `Issue ${number} actualizado: ${issue.url}`;
	}

	const title = spec.intro.find((line) => line.startsWith("# "))?.slice(2).trim();
	if (!title) throw new Refusal("La spec no tiene título (# …).");
	const url = withBodyFile(summaryOf(spec), (file) => call("issue", "create", "--title", quiet(title), "--body-file", file)).split("\n").at(-1);
	const created = url.match(/\/issues\/(\d+)$/)?.[1];
	if (!created) throw new Refusal(`GitHub no devolvió el número del issue: ${url}`);
	// Se guarda enseguida: si algo se corta después, repetir el comando actualiza este issue en lugar de crear otro.
	spec.fields.issue = created;
	project.save(spec);
	return `Issue ${created} creado: ${url}`;
};

// La pausa queda en la spec aunque GitHub falle: el flujo debe detenerse igual.
const setPause = (id, reason) => {
	const project = createProject();
	const spec = project.load(id);
	if (!reason && !spec.fields.blocked) throw new Refusal(`${spec.name} no está en pausa.`);
	spec.fields.blocked = reason;
	project.save(spec);
	const done = `${spec.name}: ${reason ? "en pausa" : "sin pausa"}.`;
	const { issue } = spec.fields;
	if (!issue) return `${done} Aún no tiene issue.`;
	const calls = reason ? [
		["issue", "edit", issue, "--add-label", "needs-human"],
		["issue", "comment", issue, "--body", quiet(`Hace falta una decisión para continuar: ${reason}`)],
	] : [["issue", "edit", issue, "--remove-label", "needs-human"]];
	const failed = calls.map((args) => gh(project.root, ...args)).filter(({ ok }) => !ok);
	return failed.length ? `${done} Aviso: no se pudo actualizar el issue ${issue} (${failed[0].out.split("\n")[0]}).` : done;
};

runCli(USAGE, ([command, id, ...rest]) => {
	if (command === "pause" && id) {
		const reason = rest.join(" ").replace(/\s+/g, " ").trim();
		if (!reason) throw new UsageError();
		return setPause(id, reason);
	}
	if (command === "resume" && id && !rest.length) return setPause(id, "");
	const valid = command === "publish" && id && (!rest.length || (rest.length === 2 && rest[0] === "--issue"));
	if (!valid) throw new UsageError();
	return publish(id, rest[1]);
});
