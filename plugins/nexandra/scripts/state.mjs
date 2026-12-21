// Único programa que cambia el estado de una spec. Ver USAGE.
import fs from "node:fs";
import path from "node:path";
import { refuseIf, runCli, UsageError } from "./lib/cli.mjs";
import { readText, Refusal } from "./lib/project.mjs";
import {
	approvalProblems, decisionsOf, findingsOf, formatProblems, hashOf, hasQuestions, parseSpec, resultOf, rulesOf, setResults, tasksOf,
} from "./lib/spec.mjs";
import { createProject } from "./lib/workspace.mjs";

const USAGE = `Uso: state.mjs <comando> (<spec> es el número de issue o el nombre del borrador)

  status [<spec>] [--json]            Estado, siguiente paso y bloqueos
  check <spec>                        Dice si un borrador está listo para aprobarse
  approve <spec> [--issue <n>]        draft → approved
  start <spec>                        approved → executing; crea la rama si no existe
  review <spec>                       executing → reviewing
  result <spec> <validar|seguridad> <aprobado|falla>
  correct <spec>                      reviewing → executing (suma una ronda)
  accept-risk <spec>                  Registra un riesgo que la persona aceptó
  pass <spec>                         reviewing → reviewed
  reopen <spec>                       Cualquiera → draft
  block <spec> <motivo>               Marca una pausa
  unblock <spec>                      Quita la pausa`;

const NEXT = { draft: "sdd-plan", approved: "sdd-execute", executing: "sdd-execute", reviewing: "sdd-review", reviewed: "sdd-close" };
const NUMBERED = /^(\d+)-/;

const requireStatus = (spec, ...allowed) => refuseIf(allowed.includes(spec.fields.status)
	? [] : [`${spec.name} está en "${spec.fields.status}"; se necesita ${allowed.join(" o ")}.`]);

// Comprobaciones comunes a toda transición posterior a la aprobación.
const requireApprovedPlan = (spec) => refuseIf([
	...(spec.fields.blocked ? [`${spec.name} está en pausa: ${spec.fields.blocked}`] : []),
	...(hasQuestions(spec) ? ["Hay preguntas abiertas."] : []),
	...(spec.name.startsWith(`${spec.fields.issue}-`) ? [] : ["El issue del encabezado no coincide con el nombre del archivo."]),
	...(spec.fields.approved_hash !== hashOf(spec) ? ["El plan cambió después de aprobarse. Volver a sdd-plan (reopen) o deshacer el cambio."] : []),
	...formatProblems(spec),
]);

const requireBranch = ({ git }, spec) => {
	const expected = `FEATURE/${spec.name}`;
	const branch = git.run("branch", "--show-current");
	refuseIf(branch === expected ? [] : [`La rama actual es "${branch}"; se necesita "${expected}".`]);
};

const dirtyFiles = (git, ...paths) => git.run("status", "--porcelain", "--untracked-files=all", ...paths).split("\n").filter(Boolean);
const CODE = ["--", ".", ":(exclude)specs"];

const requireCommitted = ({ git }, ...paths) => {
	const files = dirtyFiles(git, ...paths);
	refuseIf(files.length ? [`Hay cambios sin commit:\n  ${files.join("\n  ")}`] : []);
};

// Crea la rama de la spec desde integración, llevándose la spec aún sin commit.
const createBranch = ({ config, git }, spec) => {
	const branch = `FEATURE/${spec.name}`;
	const { integration } = config.branches;
	if (git.run("branch", "--show-current") === branch) return "";
	if (git.attempt("show-ref", "--verify", "--quiet", `refs/heads/${branch}`) !== null) throw new Refusal(`La rama "${branch}" ya existe. Cambiar a ella.`);
	const others = dirtyFiles(git).filter((line) => line.slice(3) !== `specs/${spec.name}.md`);
	if (others.length) throw new Refusal(`Hay cambios ajenos a la spec sin commit:\n  ${others.join("\n  ")}`);

	const local = git.attempt("rev-parse", "--verify", "--quiet", `refs/heads/${integration}`);
	let base = local && integration;
	let note = "";
	if (git.attempt("remote", "get-url", "origin") !== null) {
		if (git.attempt("fetch", "--quiet", "origin", integration) === null) note = ` Aviso: no se pudo actualizar "${integration}" desde origin.`;
		const remote = `origin/${integration}`;
		if (git.attempt("rev-parse", "--verify", "--quiet", `refs/remotes/${remote}`) !== null) {
			if (local && git.attempt("merge-base", "--is-ancestor", local, remote) === null) {
				throw new Refusal(`"${integration}" tiene commits que no están en origin: entrarían en esta rama o se perderían de vista. Subirlos antes con su propio PR.`);
			}
			base = remote;
		}
	}
	if (!base) throw new Refusal(`No existe la rama de integración "${integration}".`);
	if (git.attempt("cat-file", "-e", `${base}:nexandra.json`) === null) throw new Refusal(`nexandra.json no está en "${base}". Integrarlo antes de empezar.`);
	// Sin esto, en Windows y Mac una rama "feature/…" existente convertiría "FEATURE/…" en minúsculas.
	git.run("pack-refs", "--all");
	git.run("switch", "--quiet", "--no-track", "-c", branch, base);
	return note;
};

const testsMissing = ({ git }, spec) => rulesOf(spec).filter((rule) =>
	git.attempt("grep", "-qE", `(^|[^0-9])${spec.fields.issue}/${rule}([^0-9]|$)`, "--", ".", ":(exclude)specs", ":(exclude)*.md") === null);

const resetReview = (spec) => {
	setResults(spec, { Validar: { value: "pendiente" }, Seguridad: { value: "pendiente" } });
	spec.fields.reviewed_commit = "";
};

const commands = {
	check: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "draft");
		refuseIf(approvalProblems(spec));
		return `${spec.name}: listo para aprobarse.`;
	},

	approve: (project, [id], { issue }) => {
		const spec = project.load(id);
		requireStatus(spec, "draft");
		const problems = approvalProblems(spec);
		const current = spec.name.match(NUMBERED)?.[1];
		const number = issue ?? (current || spec.fields.issue);
		if (!/^[1-9]\d*$/.test(number ?? "")) problems.push("Falta el número de issue (--issue <n>).");
		else if (current && current !== number) problems.push(`La spec ya tiene el issue ${current}.`);
		else if (!current && project.listFiles().some((file) => file.startsWith(`${number}-`))) problems.push(`Ya hay una spec con el issue ${number}.`);
		refuseIf(problems);

		const previous = spec.name;
		if (!current) spec.name = `${number}-${previous}`;
		Object.assign(spec.fields, { status: "approved", issue: number, round: "0" });
		resetReview(spec);
		spec.fields.approved_hash = hashOf(spec);
		project.save(spec);
		if (spec.name !== previous) fs.rmSync(path.join(project.folder, `${previous}.md`));
		return `${spec.name}: approved. Rama: FEATURE/${spec.name}`;
	},

	start: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "approved");
		requireApprovedPlan(spec);
		const note = createBranch(project, spec);
		spec.fields.status = "executing";
		project.save(spec);
		return `${spec.name}: executing en FEATURE/${spec.name}.${note}`;
	},

	review: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "executing");
		requireApprovedPlan(spec);
		requireBranch(project, spec);
		requireCommitted(project);
		refuseIf([
			...tasksOf(spec).filter(({ done }) => !done).map((task) => `${task.id} no está terminada.`),
			...testsMissing(project, spec).map((rule) => `${rule} no tiene una prueba con el nombre "${spec.fields.issue}/${rule} · …".`),
		]);
		spec.fields.status = "reviewing";
		resetReview(spec);
		project.save(spec);
		return `${spec.name}: reviewing. Sigue validar.`;
	},

	result: (project, [id, step, value]) => {
		const title = { validar: "Validar", seguridad: "Seguridad" }[step];
		if (!title || !["aprobado", "falla"].includes(value)) throw new UsageError();
		const spec = project.load(id);
		requireStatus(spec, "reviewing");
		requireApprovedPlan(spec);
		requireBranch(project, spec);
		requireCommitted(project, ...CODE);
		const commit = project.git.run("rev-parse", "--short=12", "HEAD");
		if (title === "Seguridad") {
			const validation = resultOf(spec, "Validar");
			refuseIf(validation.value !== "aprobado" ? ["Seguridad va después de validar, que aún no está aprobado."]
				: codeChanged(project, validation.commit) ? ["El código cambió después de validar. Repetir validar."] : []);
		}
		const open = findingsOf(spec).filter(({ state }) => state === "abierto").map((finding) => finding.id);
		if (value === "aprobado") refuseIf(open.length ? [`Hay hallazgos abiertos: ${open.join(", ")}.`] : []);
		else refuseIf(open.length ? [] : ["Una falla necesita al menos un hallazgo H-xx abierto."]);
		// Validar de nuevo invalida la revisión de seguridad anterior.
		setResults(spec, { [title]: { value, commit }, ...(title === "Validar" && { Seguridad: { value: "pendiente" } }) });
		project.save(spec);
		return `${spec.name}: ${step} ${value}.`;
	},

	correct: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "reviewing");
		requireApprovedPlan(spec);
		requireBranch(project, spec);
		const round = Number(spec.fields.round || 0);
		const { maxRounds } = project.config.review;
		const open = findingsOf(spec).filter(({ state }) => state === "abierto");
		const pending = tasksOf(spec).filter(({ done }) => !done);
		refuseIf([
			...(open.length ? [] : ["No hay hallazgos abiertos que corregir."]),
			...(round >= maxRounds ? [`Se completaron las ${maxRounds} rondas de corrección. Decide la persona.`] : []),
			...open.filter((finding) => !pending.some((task) => task.findings.includes(finding.id))).map((finding) => `${finding.id} no tiene una tarea pendiente.`),
		]);
		Object.assign(spec.fields, { status: "executing", round: String(round + 1) });
		project.save(spec);
		return `${spec.name}: executing. Ronda de corrección ${round + 1} de ${maxRounds}.`;
	},

	"accept-risk": (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "reviewing");
		const [plan] = hashOf(spec).split(".");
		const decisions = decisionsOf(spec);
		const accepted = findingsOf(spec).filter(({ state }) => state === "aceptado");
		refuseIf([
			...formatProblems(spec),
			...(spec.fields.approved_hash.split(".")[0] !== plan ? ["Aceptar un riesgo solo puede cambiar Decisiones, y cambió otra parte del plan."] : []),
			...(accepted.length ? [] : ["No hay hallazgos aceptados."]),
			...accepted.filter((finding) => !finding.decisions.some((decision) => decisions.includes(decision)))
				.map((finding) => `${finding.id} no cita una decisión D-xx existente.`),
		]);
		spec.fields.approved_hash = hashOf(spec);
		project.save(spec);
		return `${spec.name}: riesgo registrado (${accepted.map((finding) => finding.id).join(", ")}).`;
	},

	pass: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "reviewing");
		requireApprovedPlan(spec);
		requireBranch(project, spec);
		requireCommitted(project, ...CODE);
		const decisions = decisionsOf(spec);
		const findings = findingsOf(spec);
		refuseIf([
			...["Validar", "Seguridad"].flatMap((title) => {
				const { value, commit } = resultOf(spec, title);
				if (value !== "aprobado") return [`${title} no está aprobado.`];
				return codeChanged(project, commit) ? [`El código cambió después de "${title}". Repetir la revisión.`] : [];
			}),
			...findings.filter(({ state }) => state === "abierto").map((finding) => `${finding.id} está abierto.`),
			...findings.filter(({ state, decisions: cited }) => state === "aceptado" && !cited.some((decision) => decisions.includes(decision)))
				.map((finding) => `${finding.id} no cita una decisión D-xx existente.`),
			...tasksOf(spec).filter(({ done }) => !done).map((task) => `${task.id} no está terminada.`),
		]);
		Object.assign(spec.fields, { status: "reviewed", reviewed_commit: project.git.run("rev-parse", "HEAD") });
		project.save(spec);
		return `${spec.name}: reviewed.`;
	},

	reopen: (project, [id]) => {
		const spec = project.load(id);
		requireStatus(spec, "approved", "executing", "reviewing", "reviewed");
		Object.assign(spec.fields, { status: "draft", round: "0", blocked: "", approved_hash: "" });
		resetReview(spec);
		project.save(spec);
		return `${spec.name}: draft. Necesita otra aprobación.`;
	},

	block: (project, [id, ...words]) => {
		const reason = words.join(" ").replace(/\s+/g, " ").trim();
		if (!reason) throw new UsageError();
		const spec = project.load(id);
		spec.fields.blocked = reason;
		project.save(spec);
		return `${spec.name}: en pausa.`;
	},

	unblock: (project, [id]) => {
		const spec = project.load(id);
		refuseIf(spec.fields.blocked ? [] : [`${spec.name} no está en pausa.`]);
		spec.fields.blocked = "";
		project.save(spec);
		return `${spec.name}: sin pausa.`;
	},

	status: (project, [id], { json }) => {
		const rows = listStatus(project).filter((row) => !id || row.name === id || row.issue === id);
		if (id && !rows.length) throw new Refusal(`No se encontró la spec "${id}".`);
		if (json) return JSON.stringify(rows, null, 2);
		if (!rows.length) return "No hay specs.";
		return rows.map((row) => [
			`${row.name} · ${row.merged ? "fusionada" : row.status}${row.round > 0 && !row.merged ? ` · ronda ${row.round}` : ""}${row.branch ? ` · ${row.branch}` : ""}`,
			...(row.merged ? [] : [`  Siguiente: ${row.next}`]),
			...row.problems.map((problem) => `  Detenida: ${problem}`),
		].join("\n")).join("\n");
	},
};

function codeChanged({ git }, commit) {
	const files = commit ? git.attempt("diff", "--name-only", commit, "HEAD", ...CODE) : null;
	return files === null || files !== "";
}

// Specs de la carpeta actual y de las demás ramas FEATURE/. Las fusionadas se reconocen en la rama de integración.
function listStatus({ config, git, folder, listFiles }) {
	const { integration } = config.branches;
	const current = git.run("branch", "--show-current");
	const sources = new Map();
	for (const file of listFiles()) sources.set(file, { branch: "", read: () => readText(path.join(folder, file)) });
	const branches = git.run("for-each-ref", "--format=%(refname:short)", "refs/heads/FEATURE").split("\n").filter(Boolean);
	for (const branch of branches.filter((name) => name !== current)) {
		const file = `${branch.slice("FEATURE/".length)}.md`;
		const text = git.attempt("show", `${branch}:specs/${file}`);
		// La versión de su propia rama es la vigente.
		if (text !== null) sources.set(file, { branch, read: () => `${text.replace(/\r\n/g, "\n")}\n` });
	}

	return [...sources].map(([file, { branch, read }]) => {
		const name = file.replace(/\.md$/, "");
		const row = { name, issue: name.match(NUMBERED)?.[1] ?? "", status: "?", round: 0, maxRounds: config.review.maxRounds, size: "", sensitive: null, branch, merged: false, next: "corregir el archivo", problems: [] };
		try {
			const spec = parseSpec(read(), name);
			const { status, round, size, sensitive, blocked, approved_hash: approvedHash } = spec.fields;
			if (!NEXT[status]) throw new Refusal(`status desconocido: "${status ?? ""}".`);
			const merged = status === "reviewed" && /^status: reviewed$/m.test(git.attempt("show", `${integration}:specs/${file}`) ?? "");
			Object.assign(row, { status, round: Number(round || 0), size, sensitive: sensitive === "true", merged, next: NEXT[status] });
			if (merged) return row;
			if (blocked) row.problems.push(blocked);
			if (hasQuestions(spec)) row.problems.push("hay preguntas abiertas");
			if (status !== "draft" && approvedHash !== hashOf(spec)) row.problems.push("el plan cambió después de aprobarse");
		} catch (error) {
			if (!(error instanceof Refusal)) throw error;
			row.problems.push(...error.problems);
		}
		return row;
	}).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
}

const parseArgs = (argv) => {
	const options = {};
	const args = [];
	for (let index = 0; index < argv.length; index += 1) {
		if (argv[index] === "--json") options.json = true;
		else if (argv[index] === "--issue") options.issue = argv[index += 1] ?? "";
		else args.push(argv[index]);
	}
	return { args, options };
};

runCli(USAGE, ([name, ...rest]) => {
	const { args, options } = parseArgs(rest);
	if (!Object.hasOwn(commands, name ?? "") || (name !== "status" && !args.length)) throw new UsageError();
	return commands[name](createProject(), args, options);
});
