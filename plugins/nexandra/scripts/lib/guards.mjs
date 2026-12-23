// Comprobaciones que comparten los scripts antes de avanzar una spec.
import { refuseIf } from "./cli.mjs";
import { formatProblems, hashOf, hasQuestions } from "./spec.mjs";

export const requireStatus = (spec, ...allowed) => refuseIf(allowed.includes(spec.fields.status)
	? [] : [`${spec.name} está en "${spec.fields.status}"; se necesita ${allowed.join(" o ")}.`]);

// Comprobaciones comunes a toda transición posterior a la aprobación.
export const requireApprovedPlan = (spec) => refuseIf([
	...(spec.fields.blocked ? [`${spec.name} está en pausa: ${spec.fields.blocked}`] : []),
	...(hasQuestions(spec) ? ["Hay preguntas abiertas."] : []),
	...(spec.name.startsWith(`${spec.fields.issue}-`) ? [] : ["El issue del encabezado no coincide con el nombre del archivo."]),
	...(spec.fields.approved_hash !== hashOf(spec) ? ["El plan cambió después de aprobarse. Volver a sdd-plan (reopen) o deshacer el cambio."] : []),
	...formatProblems(spec),
]);

export const requireBranch = ({ git }, spec) => {
	const expected = `FEATURE/${spec.name}`;
	const branch = git.run("branch", "--show-current");
	refuseIf(branch === expected ? [] : [`La rama actual es "${branch}"; se necesita "${expected}".`]);
};

export const dirtyFiles = (git, ...paths) => git.run("status", "--porcelain", "--untracked-files=all", ...paths).split("\n").filter(Boolean);
export const CODE = ["--", ".", ":(exclude)specs"];

export const requireCommitted = ({ git }, ...paths) => {
	const files = dirtyFiles(git, ...paths);
	refuseIf(files.length ? [`Hay cambios sin commit:\n  ${files.join("\n  ")}`] : []);
};

export const codeChanged = ({ git }, commit) => {
	const files = commit ? git.attempt("diff", "--name-only", commit, "HEAD", ...CODE) : null;
	return files === null || files !== "";
};
