// Integra una spec revisada: publica su PR, lo fusiona si cumple todas las condiciones y limpia.
import path from "node:path";
import { runCli, UsageError } from "./lib/cli.mjs";
import { requireApprovedPlan, requireBranch, requireStatus } from "./lib/guards.mjs";
import { readText } from "./lib/project.mjs";
import { dropBranch, finish, mergePr, openProject, publishPr, requireReady, reviewSummary } from "./lib/release.mjs";
import { contentOf, findingsOf } from "./lib/spec.mjs";

const USAGE = `Uso: close.mjs <comando> <spec>

  check     Dice si la rama está lista para publicarse
  publish   Ejecuta las pruebas, sube la rama y crea o actualiza el PR
  merge     Fusiona el PR si cumple todas las condiciones; si no, dice cuáles faltan
  clean     Después de la fusión: cierra el issue y borra las ramas y el detalle privado`;

const changeOf = ({ root, folder, integration }, spec) => ({
	branch: `FEATURE/${spec.name}`,
	base: integration,
	issue: spec.fields.issue,
	reviewed: spec.fields.reviewed_commit ?? "",
	findings: findingsOf(spec),
	detail: path.join(root, ".nexandra", "private", `${spec.fields.issue}.md`),
	prose: readText(path.join(folder, `${spec.name}.md`)),
	manual: [
		...(spec.fields.sensitive === "false" ? [] : ["El cambio es sensible."]),
		...(contentOf(spec, "Datos").includes("**") ? ["El cambio borra o transforma datos existentes."] : []),
	],
});

const check = (project, spec, change) => {
	const { git, target } = project;
	requireStatus(spec, "reviewed");
	requireApprovedPlan(spec);
	requireBranch(project, spec);
	const updated = git.run("diff", "--name-only", `${target}...HEAD`, "--", "specs/current");
	return requireReady(project, change, {
		again: " (state.mjs review)",
		problems: updated ? [] : ["Falta actualizar specs/current/ con lo que hace ahora el sistema."],
	});
};

const commands = {
	check: (project, spec, change) => `${spec.name}: lista para publicarse.${check(project, spec, change).note}`,

	publish: (project, spec, change) => {
		const { issue } = spec.fields;
		const name = spec.intro.find((line) => line.startsWith("# "))?.slice(2).trim() || spec.name;
		return publishPr(project, change, () => check(project, spec, change), {
			title: `FEATURE: #${issue} · ${name}`,
			body: [
				"### Objetivo", "", contentOf(spec, "Objetivo"), "",
				"### Alcance", "", contentOf(spec, "Alcance"), "",
				"### Revisión", "", ...reviewSummary(spec.fields.round, change.findings), "",
				`Closes #${issue}`,
			],
		});
	},

	merge: (project, spec, change) => mergePr(project, change, () => check(project, spec, change)),
	clean: (project, spec, change) => [...dropBranch(project, change), ...finish(project, change)].join("\n"),
};

runCli(USAGE, ([name, id, ...rest]) => {
	if (!Object.hasOwn(commands, name ?? "") || !id || rest.length) throw new UsageError();
	const project = openProject();
	// Al retomar clean desde integración, la spec llega con la fusión.
	if (name === "clean" && project.git.run("branch", "--show-current") === project.integration) project.git.attempt("merge", "--quiet", "--ff-only", project.target);
	const spec = project.load(id);
	return commands[name](project, spec, changeOf(project, spec));
});
