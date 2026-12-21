// Lectura de una spec y comprobaciones de su contenido. No toca disco ni git.
import { createHash } from "node:crypto";
import { Refusal } from "./project.mjs";

const REQUIRED = {
	minor: ["Objetivo", "Alcance", "Reglas", "Tareas"],
	full: ["Objetivo", "Alcance", "Flujo", "Reglas", "Riesgos", "Tareas"],
};
const FULL_ONLY = ["Flujo", "Riesgos", "Datos", "Contratos", "Interfaz"];
// Cambian durante el trabajo: no forman parte de lo aprobado.
const NOT_HASHED = ["Preguntas", "Tareas", "Desviaciones", "Revisión"];
const FIELDS = ["status", "size", "sensitive", "issue", "round", "blocked", "approved_hash", "reviewed_commit"];
const RESULT_LINE = /^- (Validar|Seguridad): (pendiente|aprobado|falla)(?: \(([0-9a-f]+)\))?$/;

export const parseSpec = (text, name) => {
	const header = text.match(/^---\n([\s\S]*?)\n---\n/);
	if (!header) throw new Refusal(`${name}: falta el encabezado entre ---.`);
	const fields = {};
	for (const line of header[1].split("\n")) {
		const match = line.match(/^([a-z_]+):[ \t]*(.*?)[ \t]*$/);
		if (!match) throw new Refusal(`${name}: línea inválida en el encabezado: "${line}".`);
		fields[match[1]] = match[2];
	}

	const intro = [];
	const sections = new Map();
	let current = intro;
	let fence = null;
	for (const line of text.slice(header[0].length).split("\n")) {
		// Un "## " dentro de un bloque de código no abre una sección.
		const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
		if (mark && !fence) fence = mark;
		else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
		const title = !fence && !mark && line.match(/^## (.+?)\s*$/)?.[1];
		if (!title) {
			current.push(line);
			continue;
		}
		if (sections.has(title)) throw new Refusal(`${name}: la sección "${title}" está repetida.`);
		current = [];
		sections.set(title, current);
	}
	return { name, fields, intro, sections };
};

export const formatSpec = ({ fields, intro, sections }) => {
	const keys = [...FIELDS, ...Object.keys(fields).filter((key) => !FIELDS.includes(key))];
	const header = keys.map((key) => `${key}: ${fields[key] ?? ""}`.trimEnd()).join("\n");
	const body = [intro, ...[...sections].map(([title, lines]) => [`## ${title}`, ...lines])].flat().join("\n");
	return `---\n${header}\n---\n${body.trimEnd()}\n`;
};

export const contentOf = (spec, title) => (spec.sections.get(title) ?? []).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim();

// Un elemento es una línea "- ..." sin sangría con sus líneas siguientes. Los tachados (~~) no cuentan.
const itemsOf = (spec, title, pattern) => {
	const items = [];
	let item = null;
	for (const line of contentOf(spec, title).split("\n")) {
		if (/^- /.test(line)) {
			const match = line.match(pattern);
			item = match && { match, text: line };
			if (item) items.push(item);
		} else if (/^\S/.test(line)) item = null;
		else if (item) item.text += `\n${line}`;
	}
	return items;
};

const mentions = (text, prefix) => [...text.matchAll(new RegExp(`\\b${prefix}-\\d{2,}\\b`, "g"))].map(([id]) => id);

export const rulesOf = (spec) => itemsOf(spec, "Reglas", /^- \*\*(R-\d{2,})\b/).map(({ match }) => match[1]);

export const tasksOf = (spec) => itemsOf(spec, "Tareas", /^- \[([ x])\] \*\*(T-\d{2,}) · (.+?)\*\*/)
	.map(({ match, text }) => ({ id: match[2], done: match[1] === "x", title: match[3], rules: mentions(text, "R"), findings: mentions(text, "H") }));

export const decisionsOf = (spec) => itemsOf(spec, "Decisiones", /^- \*\*(D-\d{2,})\b/).map(({ match }) => match[1]);

export const findingsOf = (spec) => itemsOf(spec, "Revisión", /^- \*\*(H-\d{2,}) · (crítica|alta|media|baja) · (abierto|corregido|aceptado)\*\*/)
	.map(({ match, text }) => ({ id: match[1], severity: match[2], state: match[3], decisions: mentions(text, "D") }));

const repeated = (ids) => [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];

// Líneas que parecen una regla, tarea, decisión o hallazgo pero no siguen el formato: si se ignoraran, no se comprobarían.
export const formatProblems = (spec) => [
	["Reglas", "R", rulesOf(spec)],
	["Tareas", "T", tasksOf(spec).map(({ id }) => id)],
	["Decisiones", "D", decisionsOf(spec)],
	["Revisión", "H", findingsOf(spec).map(({ id }) => id)],
].flatMap(([title, prefix, ids]) => {
	const written = contentOf(spec, title).split("\n")
		.filter((line) => new RegExp(`^\\s*(?:[-*+|]|\\d+\\.)\\s*(?:\\[.?\\]\\s*)?\\**${prefix}-\\d`).test(line)).length;
	return [
		...(written > ids.length ? [`${title}: hay ${written - ids.length} línea(s) ${prefix}-xx que no siguen el formato.`] : []),
		...repeated(ids).map((id) => `${title}: ${id} está repetido.`),
	];
});

export const hasQuestions = (spec) => spec.sections.has("Preguntas");

export const planProblems = (spec) => {
	const { size, sensitive } = spec.fields;
	const problems = formatProblems(spec);
	if (!REQUIRED[size]) problems.push("size debe ser minor o full.");
	if (!["true", "false"].includes(sensitive)) problems.push("sensitive debe ser true o false.");
	if (size === "minor" && sensitive === "true") problems.push("Un cambio sensible no puede ser un ajuste menor.");
	if (size === "minor") {
		for (const title of FULL_ONLY.filter((value) => spec.sections.has(value))) problems.push(`La sección "${title}" es de una spec completa.`);
	}
	for (const title of REQUIRED[size] ?? []) {
		if (!contentOf(spec, title)) problems.push(`La sección "${title}" falta o está vacía.`);
	}
	if (!spec.sections.has("Revisión")) problems.push('Falta la sección "Revisión".');
	if (hasQuestions(spec)) problems.push("Hay preguntas abiertas.");
	const rules = rulesOf(spec);
	const tasks = tasksOf(spec);
	if (!rules.length) problems.push("No hay reglas R-xx.");
	if (!tasks.length) problems.push("No hay tareas T-xx.");
	for (const id of rules.filter((rule) => !tasks.some((task) => task.rules.includes(rule)))) problems.push(`${id} no tiene una tarea.`);
	for (const task of tasks) {
		for (const id of task.rules.filter((rule) => !rules.includes(rule))) problems.push(`${task.id} cita ${id}, que no existe.`);
	}
	return problems;
};

export const approvalProblems = (spec) => [
	...planProblems(spec),
	...(spec.fields.blocked ? [`${spec.name} está en pausa: ${spec.fields.blocked}`] : []),
	...(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(spec.name) ? [] : ["El nombre debe usar minúsculas sin acentos, números y guiones."]),
];

const digest = (value) => createHash("sha256").update(value).digest("hex").slice(0, 16);
const normalized = (lines) => lines.map((line) => line.trimEnd()).join("\n").trim();

// Dos partes: el plan y sus decisiones. Aceptar un riesgo solo puede cambiar la segunda.
export const hashOf = (spec) => {
	const plan = [...spec.sections].filter(([title]) => !NOT_HASHED.includes(title) && title !== "Decisiones")
		.map(([title, lines]) => [title, normalized(lines)]);
	const { size, sensitive } = spec.fields;
	return `${digest(JSON.stringify([size, sensitive, normalized(spec.intro), plan]))}.${digest(normalized(spec.sections.get("Decisiones") ?? []))}`;
};

export const resultOf = (spec, title) => {
	const match = (spec.sections.get("Revisión") ?? []).map((line) => line.match(RESULT_LINE)).find((value) => value?.[1] === title);
	return { value: match?.[2] ?? "pendiente", commit: match?.[3] };
};

export const setResults = (spec, results) => {
	const line = (title) => {
		const { value, commit } = results[title] ?? resultOf(spec, title);
		return `- ${title}: ${value}${commit ? ` (${commit})` : ""}`;
	};
	const rest = (spec.sections.get("Revisión") ?? []).filter((value) => !RESULT_LINE.test(value)).join("\n").trim();
	spec.sections.set("Revisión", ["", line("Validar"), line("Seguridad"), ...(rest ? ["", ...rest.split("\n")] : []), ""]);
};
