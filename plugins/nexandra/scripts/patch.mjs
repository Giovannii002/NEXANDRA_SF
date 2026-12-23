// Lleva un cambio sin spec: rama, revisión, PR, fusión y limpieza. Ver USAGE.
import fs from "node:fs";
import path from "node:path";
import { createBranch } from "./lib/branches.mjs";
import { refuseIf, runCli, UsageError } from "./lib/cli.mjs";
import { createIssue, gh, openIssue, quiet } from "./lib/github.mjs";
import { CODE, codeChanged, requireCommitted } from "./lib/guards.mjs";
import { readText, Refusal } from "./lib/project.mjs";
import { dropBranch, fetchBranch, findPr, finish, mergePr, openProject, publishPr, requireMergedPr, requireReady, reviewSummary } from "./lib/release.mjs";
import { createProject } from "./lib/workspace.mjs";

const USAGE = `Uso: patch.mjs <comando> (salvo start, actúa sobre la rama actual)

  start <FIX|HOTFIX> <nombre> (--issue <n> | --title <título> --body-file <archivo>)
  start <REFACTOR|CHORE> <nombre>
                          Crea la rama y, con --title, también el issue
  status [--json]         Ramas de parches y en qué va su revisión
  result <validar|seguridad> <aprobado|falla>
  correct                 Empieza una ronda de corrección
  publish --title <título> --body-file <archivo> --sensitive <true|false>
                          Ejecuta las pruebas, sube la rama y crea o actualiza el PR
  merge                   Fusiona el PR si cumple todas las condiciones; si no, dice cuáles faltan
  port [<rama>]           HOTFIX ya fusionado en producción: crea la rama que lo lleva a integración
  clean [<rama>]          Después de la fusión: cierra el issue y borra las ramas y el detalle privado`;

const TYPES = ["FIX", "HOTFIX", "REFACTOR", "CHORE"];
const WITH_ISSUE = ["FIX", "HOTFIX"];
const PORT = "-integracion";
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FINDING = /^## (H-\d{2,}) · (crítica|alta|media|baja) · (abierto|corregido|aceptado)\s*$/;
// Nombres habituales de archivos de prueba en distintos lenguajes.
const TEST_FILE = /(^|\/)(tests?|__tests__|__snapshots__|spec)\/|[._-](test|spec)s?\.[^/]+$|(^|\/)test_[^/]+$|Tests?\.\w+$/;
const DOC_FILE = /\.(md|txt)$/i;

const parseBranch = (branch) => {
	const [, type, name] = branch.match(/^([A-Z]+)\/(.+)$/) ?? [];
	const issue = name?.match(/^(\d+)-/)?.[1] ?? "";
	if (!TYPES.includes(type) || (WITH_ISSUE.includes(type) && !issue)) throw new Refusal(`"${branch}" no es una rama de sdd-patch.`);
	const isPort = type === "HOTFIX" && name.endsWith(PORT);
	// La rama que lleva un HOTFIX a integración comparte su revisión.
	const origin = isPort ? branch.slice(0, -PORT.length) : branch;
	return { branch, type, issue: WITH_ISSUE.includes(type) ? issue : "", isPort, origin };
};

const currentPatch = ({ git }, branch) => parseBranch(branch ?? git.run("branch", "--show-current"));

// El avance y el detalle de los hallazgos se quedan en la computadora. Si faltan, se repite la revisión.
const filesOf = ({ root }, { origin }) => {
	const base = path.join(root, ".nexandra", "private", origin.replace("/", "-"));
	return { record: `${base}.json`, detail: `${base}.md` };
};

const loadRecord = (project, patch) => {
	const { record } = filesOf(project, patch);
	if (!fs.existsSync(record)) return { round: 0 };
	try {
		return JSON.parse(readText(record));
	} catch (error) {
		if (error instanceof Refusal) throw error;
		throw new Refusal(`${record} está dañado. Borrarlo y repetir la revisión.`);
	}
};

const saveRecord = (project, patch, record) => {
	const file = filesOf(project, patch).record;
	if (project.git.attempt("check-ignore", "-q", ".nexandra/private/x") === null) throw new Refusal(".nexandra/private/ no está en .gitignore. Preparar el proyecto con sdd-init.");
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
};

const findingsOf = (project, patch) => {
	const { detail } = filesOf(project, patch);
	if (!fs.existsSync(detail)) return [];
	const lines = readText(detail).split("\n").filter((line) => /^\s*#+\s*H-\d/.test(line));
	const findings = lines.map((line) => line.match(FINDING));
	const ids = findings.map((match) => match?.[1]);
	refuseIf([
		...lines.filter((_, index) => !findings[index]).map((line) => `Hallazgo mal escrito: "${line}". Usar "## H-01 · alta · abierto".`),
		...ids.filter((id, index) => id && ids.indexOf(id) !== index).map((id) => `${id} está repetido.`),
	]);
	return findings.map(([, id, severity, state]) => ({ id, severity, state }));
};

const openIds = (findings) => findings.filter(({ state }) => state === "abierto").map(({ id }) => id);
const requireReviewed = ({ type }) => refuseIf(type === "CHORE" ? ["Un CHORE no lleva esta revisión. Si cambia código del sistema, es otro tipo."] : []);

const baseOf = ({ integration, trusted }, { type, isPort }) => {
	if (type !== "HOTFIX" || isPort) return integration;
	if (!trusted.branches.production) throw new Refusal("Un HOTFIX necesita branches.production en nexandra.json.");
	return trusted.branches.production;
};

const changeOf = (project, patch, prose = "") => {
	const { git, trusted, integration } = project;
	const base = baseOf(project, patch);
	if (base !== integration) fetchBranch(project, base);
	const record = loadRecord(project, patch);
	const change = {
		branch: patch.branch,
		base,
		issue: patch.issue,
		reviewed: patch.type === "CHORE" ? null : record.seguridad ?? "",
		findings: findingsOf(project, patch),
		detail: filesOf(project, patch).detail,
		prose,
		manual: record.sensitive === false ? [] : ["El cambio es sensible."],
		...(base !== integration && { afterMerge: "port" }),
	};
	if (patch.type === "CHORE") {
		const rules = Object.values(trusted.rules ?? {}).flat();
		const files = git.run("diff", "--name-only", `origin/${base}...HEAD`).split("\n").filter(Boolean);
		// Nadie más revisó un CHORE: solo la documentación se fusiona sin la persona.
		if (files.some((file) => !DOC_FILE.test(file) || rules.includes(file))) change.manual.push("El CHORE cambia algo más que documentación y no lo revisó nadie más.");
	}
	return { change, record };
};

const check = (project, patch, change) => {
	const { git } = project;
	const { type, issue } = patch;
	const range = `origin/${change.base}...HEAD`;
	const open = openIds(change.findings);
	if (type !== "CHORE" && !change.reviewed) throw new Refusal("Falta aprobar validar y seguridad.");
	const oldTests = type === "REFACTOR" ? git.run("diff", "--name-only", "--no-renames", "--diff-filter=MDT", range, ...CODE).split("\n").filter((file) => TEST_FILE.test(file)) : [];
	const reproduced = !issue || git.attempt("grep", "-qF", `#${issue} ·`, "--", ".", ":(exclude)specs", ":(exclude)*.md") !== null;
	return requireReady(project, change, {
		again: "",
		problems: [
			...(git.run("diff", "--name-only", range) ? [] : ["La rama no tiene cambios."]),
			...(open.length ? [`Hay hallazgos abiertos: ${open.join(", ")}.`] : []),
			...(reproduced ? [] : [`Falta la prueba que reproduce el error, con el nombre "#${issue} · …".`]),
			...(oldTests.length ? [`Un REFACTOR no modifica las pruebas que ya existen:\n  ${oldTests.join("\n  ")}`] : []),
		],
	});
};

const required = (options, ...names) => {
	if (names.some((name) => !options[name]?.trim()) || Object.keys(options).some((name) => !names.includes(name))) throw new UsageError();
};

const commands = {
	start: ([type, name, ...rest], options) => {
		if (!TYPES.includes(type) || !name || rest.length) throw new UsageError();
		const hasIssue = WITH_ISSUE.includes(type);
		if (!hasIssue) required(options);
		else if (options.issue !== undefined) required(options, "issue");
		else required(options, "title", "body-file");
		refuseIf(NAME.test(name) && !name.endsWith(PORT) ? [] : [`El nombre debe usar minúsculas sin acentos, números y guiones, y no terminar en "${PORT}".`]);

		const project = openProject();
		const base = baseOf(project, { type });
		requireCommitted(project);
		if (options.issue && !/^[1-9]\d*$/.test(options.issue)) throw new UsageError();
		let number = options.issue ?? "";
		let created = "";
		if (number) openIssue(project.root, number);
		else if (hasIssue) {
			const issue = createIssue(project.root, options.title, quiet(readText(options["body-file"])));
			number = issue.number;
			created = ` Issue creado: ${issue.url}.`;
		}
		const branch = `${type}/${number ? `${number}-` : ""}${name}`;
		try {
			if (project.git.run("branch", "--show-current") === branch) throw new Refusal(`Ya se está en "${branch}". Continuar ahí.`);
			const note = createBranch(project, { branch, base });
			saveRecord(project, parseBranch(branch), { round: 0 });
			return `Rama creada: ${branch}, desde "${base}".${created}${note}`;
		} catch (error) {
			if (error instanceof Refusal && created) throw new Refusal([...error.problems, `El issue ${number} ya se creó: repetir con --issue ${number}.`]);
			throw error;
		}
	},

	status: (args, { json, ...options }) => {
		if (args.length) throw new UsageError();
		required(options);
		const project = createProject();
		const { git, config } = project;
		const current = git.run("branch", "--show-current");
		const rows = git.run("for-each-ref", "--format=%(refname:short)", ...TYPES.map((type) => `refs/heads/${type}`)).split("\n").filter(Boolean).map((branch) => {
			const row = { branch, current: branch === current, round: 0, maxRounds: config.review.maxRounds, validar: false, seguridad: false, open: [], problems: [] };
			try {
				const patch = parseBranch(branch);
				const { round, validar, seguridad } = loadRecord(project, patch);
				const holds = (commit) => Boolean(commit) && git.attempt("diff", "--quiet", commit, branch, ...CODE) !== null;
				Object.assign(row, { round, validar: holds(validar), seguridad: holds(seguridad), open: openIds(findingsOf(project, patch)) });
			} catch (error) {
				if (!(error instanceof Refusal)) throw error;
				row.problems.push(...error.problems);
			}
			return row;
		});
		if (json) return JSON.stringify(rows, null, 2);
		if (!rows.length) return "No hay parches en curso.";
		return rows.map((row) => [
			`${row.branch}${row.current ? " · rama actual" : ""}${row.round ? ` · ronda ${row.round}` : ""}`,
			...(row.branch.startsWith("CHORE/") ? [] : [`  Validar: ${row.validar ? "aprobado" : "pendiente"} · Seguridad: ${row.seguridad ? "aprobado" : "pendiente"}`]),
			...(row.open.length ? [`  Hallazgos abiertos: ${row.open.join(", ")}`] : []),
			...row.problems.map((problem) => `  Detenida: ${problem}`),
		].join("\n")).join("\n");
	},

	result: ([step, value, ...rest], options) => {
		if (!["validar", "seguridad"].includes(step) || !["aprobado", "falla"].includes(value) || rest.length) throw new UsageError();
		required(options);
		const project = createProject();
		const patch = currentPatch(project);
		requireReviewed(patch);
		requireCommitted(project);
		const record = loadRecord(project, patch);
		if (step === "seguridad") {
			refuseIf(!record.validar ? ["Seguridad va después de validar, que aún no está aprobado."]
				: codeChanged(project, record.validar) ? ["El código cambió después de validar. Repetir validar."] : []);
		}
		const open = openIds(findingsOf(project, patch));
		if (value === "aprobado") refuseIf(open.length ? [`Hay hallazgos abiertos: ${open.join(", ")}.`] : []);
		else refuseIf(open.length ? [] : ["Una falla necesita al menos un hallazgo H-xx abierto."]);
		// Validar de nuevo invalida la revisión de seguridad anterior.
		if (step === "validar") delete record.seguridad;
		if (value === "aprobado") record[step] = project.git.run("rev-parse", "HEAD");
		else delete record[step];
		saveRecord(project, patch, record);
		return `${patch.branch}: ${step} ${value}.`;
	},

	correct: (args, options) => {
		if (args.length) throw new UsageError();
		required(options);
		const project = createProject();
		const patch = currentPatch(project);
		requireReviewed(patch);
		const { maxRounds } = project.config.review;
		const { round, sensitive } = loadRecord(project, patch);
		refuseIf([
			...(openIds(findingsOf(project, patch)).length ? [] : ["No hay hallazgos abiertos que corregir."]),
			...(round >= maxRounds ? [`Se completaron las ${maxRounds} rondas de corrección. Decide la persona.`] : []),
		]);
		saveRecord(project, patch, { round: round + 1, sensitive });
		return `${patch.branch}: ronda de corrección ${round + 1} de ${maxRounds}.`;
	},

	publish: (args, options) => {
		if (args.length) throw new UsageError();
		required(options, "title", "body-file", "sensitive");
		if (!["true", "false"].includes(options.sensitive)) throw new UsageError();
		const project = openProject();
		const patch = currentPatch(project);
		const { type, issue } = patch;
		const text = readText(options["body-file"]).trim();
		refuseIf(text ? [] : ["El texto del PR está vacío."]);
		const { change, record } = changeOf(project, patch, `${options.title}\n${text}`);
		const result = publishPr(project, change, () => check(project, patch, change), {
			title: `${type}: ${issue ? `#${issue} · ` : ""}${options.title.trim()}${patch.isPort ? " (a integración)" : ""}`,
			body: [
				"### Cambio", "", text, "",
				...(type === "CHORE" ? [] : ["### Revisión", "", ...reviewSummary(record.round, change.findings), ""]),
				// El issue de un HOTFIX sigue abierto hasta que también llegue a integración.
				...(issue ? [`${change.base === project.integration ? "Closes" : "Issue:"} #${issue}`] : []),
			],
		});
		saveRecord(project, patch, { ...record, sensitive: options.sensitive === "true" });
		return result;
	},

	merge: (args, options) => {
		if (args.length) throw new UsageError();
		required(options);
		const project = openProject();
		const patch = currentPatch(project);
		const { change } = changeOf(project, patch);
		return mergePr(project, change, () => check(project, patch, change));
	},

	port: ([branch, ...rest], options) => {
		if (rest.length) throw new UsageError();
		required(options);
		const project = openProject();
		const patch = currentPatch(project, branch);
		const { git, integration } = project;
		const { change } = changeOf(project, patch);
		if (patch.type !== "HOTFIX" || patch.isPort || change.base === integration) throw new Refusal(`"${patch.branch}" no necesita llevarse a integración.`);
		const pr = findPr(project, change);
		requireMergedPr(change, pr);
		if (git.attempt("cat-file", "-e", `${pr.headRefOid}^{commit}`) === null) throw new Refusal("El commit fusionado no está en esta computadora. Traerlo con git fetch origin.");
		requireCommitted(project);
		const target = `${patch.branch}${PORT}`;
		const note = createBranch(project, { branch: target, base: integration });
		gh(project.root, "issue", "edit", patch.issue, "--remove-label", "needs-human");
		if (git.attempt("merge", "--quiet", "--no-ff", "-m", `HOTFIX: #${patch.issue} · a integración`, pr.headRefOid) === null) {
			throw new Refusal(`Rama creada: ${target}, pero la fusión no terminó. Resolver los conflictos, hacer el commit y repetir la revisión.`);
		}
		return `Rama creada: ${target}. Sigue publish.${note}`;
	},

	clean: ([branch, ...rest], options) => {
		if (rest.length) throw new UsageError();
		required(options);
		const project = openProject();
		const patch = currentPatch(project, branch);
		const { change } = changeOf(project, patch);
		if (change.base !== project.integration) throw new Refusal(`Falta llevar "${patch.branch}" a integración: ejecutar port, y clean desde esa rama.`);
		const report = dropBranch(project, change);
		if (patch.isPort) report.push(...dropBranch(project, changeOf(project, parseBranch(patch.origin)).change));
		report.push(...finish(project, change));
		fs.rmSync(filesOf(project, patch).record, { force: true });
		return report.join("\n");
	},
};

const OPTIONS = ["issue", "title", "body-file", "sensitive"];
const parseArgs = (argv) => {
	const options = {};
	const args = [];
	for (let index = 0; index < argv.length; index += 1) {
		const name = argv[index].startsWith("--") && argv[index].slice(2);
		if (name === "json") options.json = true;
		else if (OPTIONS.includes(name)) options[name] = argv[index += 1] ?? "";
		else if (name) throw new UsageError();
		else args.push(argv[index]);
	}
	return { args, options };
};

runCli(USAGE, ([name, ...rest]) => {
	if (!Object.hasOwn(commands, name ?? "")) throw new UsageError();
	const { args, options } = parseArgs(rest);
	return commands[name](args, options);
});
