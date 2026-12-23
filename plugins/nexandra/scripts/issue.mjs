// Publica en GitHub el resumen de una spec: objetivo, alcance y tareas. Nunca reglas, riesgos ni hallazgos.
import { refuseIf, runCli, UsageError } from "./lib/cli.mjs";
import { callGh, createIssue, gh, mergeSummary, openIssue, quiet, withBodyFile, wrapSummary } from "./lib/github.mjs";
import { Refusal } from "./lib/project.mjs";
import { approvalProblems, contentOf, tasksOf } from "./lib/spec.mjs";
import { createProject } from "./lib/workspace.mjs";

const USAGE = `Uso: issue.mjs publish <spec> [--issue <n>]

     issue.mjs pause <spec> <motivo>
     issue.mjs resume <spec>

  publish crea el issue de la spec o actualiza el que ya tiene, y guarda su número en el encabezado.
  Con --issue usa uno existente: conserva su título y su texto, y agrega el resumen al final.
  pause marca la spec en pausa y lo avisa en el issue. El motivo es público. resume la quita.`;

const summaryOf = (spec) => wrapSummary([
	"### Objetivo", "", contentOf(spec, "Objetivo"), "",
	"### Alcance", "", contentOf(spec, "Alcance"), "",
	"### Avance", "", ...tasksOf(spec).map(({ id, done, title }) => `- [${done ? "x" : " "}] ${id} · ${title}`), "",
	"La spec completa está en la carpeta `specs/`.",
]);

const publish = (id, requested) => {
	const project = createProject();
	const spec = project.load(id);
	if (spec.fields.status === "draft") refuseIf(approvalProblems(spec));
	const known = spec.fields.issue || spec.name.match(/^(\d+)-/)?.[1];
	if (requested !== undefined && !/^[1-9]\d*$/.test(requested)) throw new UsageError();
	if (requested && known && requested !== known) throw new Refusal(`La spec ya tiene el issue ${known}.`);
	const number = requested ?? known;

	if (number) {
		if (project.listFiles().some((file) => file !== `${spec.name}.md` && file.startsWith(`${number}-`))) throw new Refusal(`Ya hay una spec con el issue ${number}.`);
		const issue = openIssue(project.root, number);
		withBodyFile(mergeSummary(issue.body, summaryOf(spec)), (file) => callGh(project.root, "issue", "edit", number, "--body-file", file));
		if (!known) {
			spec.fields.issue = number;
			project.save(spec);
		}
		return `Issue ${number} actualizado: ${issue.url}`;
	}

	const title = spec.intro.find((line) => line.startsWith("# "))?.slice(2).trim();
	if (!title) throw new Refusal("La spec no tiene título (# …).");
	const { number: created, url } = createIssue(project.root, title, summaryOf(spec));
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
