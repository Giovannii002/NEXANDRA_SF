// Integra una spec revisada: publica su PR, lo fusiona si cumple todas las condiciones y limpia.
import fs from "node:fs";
import path from "node:path";
import { refuseIf, runCli, UsageError } from "./lib/cli.mjs";
import { runCommand } from "./lib/command.mjs";
import { callGh, gh, mergeSummary, quiet, withBodyFile, wrapSummary } from "./lib/github.mjs";
import { CODE, requireApprovedPlan, requireBranch, requireCommitted, requireStatus } from "./lib/guards.mjs";
import { keepFindings, leakedFindings } from "./lib/leaks.mjs";
import { parseConfig, readText, Refusal } from "./lib/project.mjs";
import { contentOf, findingsOf } from "./lib/spec.mjs";
import { createProject } from "./lib/workspace.mjs";

const USAGE = `Uso: close.mjs <comando> <spec>

  check     Dice si la rama está lista para publicarse
  publish   Ejecuta las pruebas, sube la rama y crea o actualiza el PR
  merge     Fusiona el PR si cumple todas las condiciones; si no, dice cuáles faltan
  clean     Después de la fusión: cierra el issue y borra las ramas y el detalle privado`;

const SETTLE_MS = 2 * 60_000;
const PR_FIELDS = "number,url,state,isDraft,isCrossRepository,baseRefName,headRefOid,body,updatedAt,mergeable,mergeStateStatus,statusCheckRollup";
const testedRef = (spec) => `refs/nexandra/tested/${spec.name}`;
const privateFile = ({ root }, spec) => path.join(root, ".nexandra", "private", `${spec.fields.issue}.md`);

const openProject = () => {
	const project = createProject();
	const { config, git } = project;
	const { integration } = config.branches;
	if (git.attempt("remote", "get-url", "origin") === null) throw new Refusal('No hay un remoto "origin".');
	if (git.attempt("fetch", "--quiet", "origin", integration) === null) throw new Refusal(`No se pudo traer "${integration}" desde origin.`);
	const target = `origin/${integration}`;
	// La configuración que manda es la de integración: un cambio no puede elegir su destino ni habilitar su fusión.
	const trusted = parseConfig(git.run("show", `${target}:nexandra.json`));
	if (trusted.branches.integration !== integration) throw new Refusal(`En "${target}", la rama de integración es "${trusted.branches.integration}", no "${integration}".`);
	return { ...project, integration, target, trusted };
};

// Código que no viene ni de lo revisado ni de una fusión limpia con integración.
const unreviewed = ({ git, target }, spec) => {
	const reviewed = spec.fields.reviewed_commit;
	if (!/^[0-9a-f]{40,64}$/.test(reviewed ?? "") || git.attempt("merge-base", "--is-ancestor", reviewed, "HEAD") === null) throw new Refusal("El commit revisado no está en esta rama. Repetir la revisión.");
	const { status, out, err } = git.execute(["merge-tree", "--write-tree", "--no-messages", reviewed, target]);
	if (status !== 0 && status !== 1) throw new Refusal(`git merge-tree falló: ${err}`);
	const files = git.run("diff", "--name-only", out.split("\n")[0], "HEAD", ...CODE).split("\n").filter(Boolean);
	return { conflicts: status === 1, files };
};

const requireReady = (project, spec) => {
	const { git, target } = project;
	requireStatus(spec, "reviewed");
	requireApprovedPlan(spec);
	requireBranch(project, spec);
	requireCommitted(project);
	if (git.attempt("merge-base", "--is-ancestor", target, "HEAD") === null) throw new Refusal(`Falta traer lo nuevo de "${target}" a esta rama.`);

	const { conflicts, files } = unreviewed(project, spec);
	const range = `${target}..HEAD`;
	const changed = git.run("log", "--format=", "--name-only", range).split("\n");
	const detail = privateFile(project, spec);
	const hasDetail = fs.existsSync(detail);
	const leaks = hasDetail ? leakedFindings(readText(detail), git.run("log", "-p", "--cc", "--format=%B", range),
		`${git.run("log", "--format=%B", range)}\n${readText(path.join(project.folder, `${spec.name}.md`))}`) : [];
	refuseIf([
		...(files.length ? [`Este código cambió después de la revisión. Volver a revisar (state.mjs review):\n  ${files.join("\n  ")}`] : []),
		...(git.run("diff", "--name-only", `${target}...HEAD`, "--", "specs/current") ? [] : ["Falta actualizar specs/current/ con lo que hace ahora el sistema."]),
		...(changed.some((file) => file.startsWith(".nexandra/private/")) ? ["Hay archivos de .nexandra/private/ en los commits."] : []),
		...leaks.map((id) => `Los commits o la spec repiten el detalle privado de ${id}.`),
	]);
	const unchecked = findingsOf(spec).length && !hasDetail;
	return { conflicts, note: unchecked ? "\nAviso: no está el detalle privado de los hallazgos; no se pudo comprobar que no se publique." : "" };
};

const findPr = ({ root }, spec) => {
	const found = JSON.parse(callGh(root, "pr", "list", "--head", `FEATURE/${spec.name}`, "--state", "all", "--json", PR_FIELDS))
		.filter((pr) => !pr.isCrossRepository);
	return found.find(({ state }) => state === "OPEN") ?? found.find(({ state }) => state === "MERGED") ?? found[0];
};

const requireOpenPr = (project, pr) => {
	if (pr.state === "MERGED") throw new Refusal(`El PR ya está fusionado: ${pr.url}. Sigue clean.`);
	if (pr.state !== "OPEN") throw new Refusal(`El PR se cerró sin fusionar: ${pr.url}. Decide la persona.`);
	if (pr.baseRefName !== project.integration) throw new Refusal(`El PR va a "${pr.baseRefName}", no a "${project.integration}": ${pr.url}`);
};

// Solo cuántos hallazgos hubo y su estado: el PR es público.
const reviewSummary = (spec) => {
	const counts = new Map();
	for (const { severity, state } of findingsOf(spec)) counts.set(`${severity} · ${state}`, (counts.get(`${severity} · ${state}`) ?? 0) + 1);
	return [`- Rondas de corrección: ${spec.fields.round || 0}`, ...(counts.size ? [...counts].map(([kind, count]) => `- Hallazgos ${kind}: ${count}`) : ["- Sin hallazgos"])];
};

const runTests = ({ root, config, git }, spec) => {
	const { status, out, err, error } = runCommand(config.commands.test, [], { cwd: root, shell: true });
	if (status !== 0) throw new Refusal(`Las pruebas fallan (${config.commands.test}):\n${`${out}\n${err || error || ""}`.trim().split("\n").slice(-40).join("\n")}`);
	requireCommitted({ git });
	git.run("update-ref", testedRef(spec), "HEAD");
};

const ageOf = (iso) => Date.now() - Date.parse(iso);
const checkState = ({ status, conclusion, state }) => {
	if (state) return state === "SUCCESS" ? "ok" : ["PENDING", "EXPECTED"].includes(state) ? "wait" : "bad";
	if (status !== "COMPLETED") return "wait";
	return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(conclusion) ? "ok" : "bad";
};

const QUERY = "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){"
	+ "reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved}} comments(last:100){totalCount nodes{isMinimized author{__typename}}} "
	+ "reviews(last:100){totalCount nodes{body author{__typename}}} latestReviews(first:100){nodes{state}}}}}";

// Los comentarios generales no se pueden marcar como resueltos: cualquiera de una persona detiene la fusión.
const hasOpenComments = ({ root }, pr) => {
	const [, host, owner, name] = pr.url.match(/^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/\d+$/) ?? [];
	if (!host) throw new Refusal(`Dirección de PR desconocida: ${pr.url}`);
	const { data } = JSON.parse(callGh(root, "api", "graphql", "--hostname", host, "-f", `query=${QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${pr.number}`));
	const { reviewThreads, comments, reviews, latestReviews } = data.repository.pullRequest;
	const byPerson = ({ author }) => author?.__typename !== "Bot";
	return reviewThreads.pageInfo.hasNextPage || comments.totalCount > 100 || reviews.totalCount > 100
		|| reviewThreads.nodes.some(({ isResolved }) => !isResolved)
		|| comments.nodes.some((comment) => byPerson(comment) && !comment.isMinimized)
		|| reviews.nodes.some((review) => byPerson(review) && review.body.trim())
		|| latestReviews.nodes.some(({ state }) => state === "CHANGES_REQUESTED");
};

// `person`: solo lo resuelve la persona. `wait`: puede cumplirse solo en unos minutos.
const mergeConditions = (project, spec, pr, { conflicts }) => {
	const { git, trusted, integration } = project;
	const { production } = trusted.branches;
	const checks = (pr.statusCheckRollup ?? []).map(checkState);
	const settled = ageOf(pr.updatedAt) >= SETTLE_MS;
	const hasWorkflows = Boolean(git.run("ls-files", ".github/workflows"));
	const person = [
		...(trusted.merge?.auto === true ? [] : ["El proyecto no tiene habilitada la fusión automática."]),
		...(production ? [] : ["nexandra.json no declara branches.production."]),
		...(production === integration ? ["La rama de integración es la de producción."] : []),
		...(spec.fields.sensitive === "false" ? [] : ["El cambio es sensible."]),
		...(contentOf(spec, "Datos").includes("**") ? ["El cambio borra o transforma datos existentes."] : []),
		...(findingsOf(spec).some(({ state }) => state === "aceptado") ? ["Se aceptaron riesgos durante la revisión."] : []),
		...(conflicts ? ["Hubo conflictos al traer lo nuevo de integración."] : []),
		...(pr.isDraft ? ["El PR es un borrador."] : []),
		...(pr.mergeable === "CONFLICTING" ? ["El PR tiene conflictos."] : []),
		...(checks.includes("bad") ? ["Hay comprobaciones del PR que fallan."] : []),
		...(settled && !checks.length && hasWorkflows ? ["El proyecto tiene comprobaciones, pero no aparecen en el PR."] : []),
		...(hasOpenComments(project, pr) ? ["Hay comentarios o revisiones sin resolver en el PR."] : []),
	];
	const waiting = checks.includes("wait");
	const wait = [
		...(waiting ? ["Las comprobaciones del PR siguen corriendo."] : []),
		...(settled ? [] : ["El PR se acaba de actualizar: sus comprobaciones pueden tardar en aparecer."]),
		...(pr.mergeable === "UNKNOWN" || pr.mergeStateStatus === "UNKNOWN" ? ["GitHub aún calcula si se puede fusionar."] : []),
	];
	if (!person.length && !wait.length && !["CLEAN", "HAS_HOOKS"].includes(pr.mergeStateStatus)) person.push(`GitHub no permite la fusión (${pr.mergeStateStatus}).`);
	return { person, wait };
};

const commands = {
	check: (project, spec) => `${spec.name}: lista para publicarse.${requireReady(project, spec).note}`,

	publish: (project, spec) => {
		const { root, git, integration } = project;
		const previous = findPr(project, spec);
		if (previous) requireOpenPr(project, previous);
		const { note } = requireReady(project, spec);
		runTests(project, spec);
		const branch = `FEATURE/${spec.name}`;
		git.run("push", "--quiet", "--set-upstream", "origin", `HEAD:refs/heads/${branch}`);

		const { issue } = spec.fields;
		const name = spec.intro.find((line) => line.startsWith("# "))?.slice(2).trim() || spec.name;
		const title = quiet(`FEATURE: #${issue} · ${name}`);
		const summary = wrapSummary([
			"### Objetivo", "", contentOf(spec, "Objetivo"), "",
			"### Alcance", "", contentOf(spec, "Alcance"), "",
			"### Revisión", "", ...reviewSummary(spec), "",
			`Closes #${issue}`,
		]);
		return withBodyFile(mergeSummary(previous?.body ?? "", summary), (file) => {
			if (previous) {
				callGh(root, "pr", "edit", String(previous.number), "--body-file", file);
				return `PR actualizado: ${previous.url}${note}`;
			}
			const url = callGh(root, "pr", "create", "--base", integration, "--head", branch, "--title", title, "--body-file", file).split("\n").at(-1);
			return `PR creado: ${url}${note}`;
		});
	},

	merge: (project, spec) => {
		const { root, git } = project;
		const pr = findPr(project, spec);
		if (!pr) throw new Refusal("No hay un PR. Ejecutar publish.");
		requireOpenPr(project, pr);
		const ready = requireReady(project, spec);
		const head = git.run("rev-parse", "HEAD");
		if (pr.headRefOid !== head || git.attempt("rev-parse", "--verify", "--quiet", testedRef(spec)) !== head) throw new Refusal("El PR no tiene el último commit probado. Ejecutar publish.");

		const { person, wait } = mergeConditions(project, spec, pr, ready);
		if (person.length) {
			const label = gh(root, "issue", "edit", spec.fields.issue, "--add-label", "needs-human");
			throw new Refusal([`El PR queda para la persona: ${pr.url}`, ...person, ...(label.ok ? [] : [`Aviso: no se pudo etiquetar el issue ${spec.fields.issue}.`])]);
		}
		if (wait.length) throw new Refusal(["Esperar y repetir merge.", ...wait]);
		// Sin --admin: las protecciones de la rama siempre mandan.
		callGh(root, "pr", "merge", String(pr.number), "--merge", "--match-head-commit", head);
		if (findPr(project, spec)?.state !== "MERGED") throw new Refusal(`GitHub aceptó la fusión, pero aún no termina: ${pr.url}. Comprobarla antes de clean.`);
		return `PR fusionado: ${pr.url}`;
	},

	clean: (project, spec) => {
		const { root, git, integration, target } = project;
		const branch = `FEATURE/${spec.name}`;
		const pr = findPr(project, spec);
		if (pr?.state !== "MERGED") throw new Refusal(`El PR no está fusionado${pr ? `: ${pr.url}` : "."}`);
		if (pr.baseRefName !== integration) throw new Refusal(`El PR se fusionó en "${pr.baseRefName}", no en "${integration}".`);
		requireCommitted(project);
		const isMerged = (commit) => commit === pr.headRefOid || git.attempt("merge-base", "--is-ancestor", commit, target) !== null;
		const local = git.attempt("rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
		if (local && !isMerged(local)) throw new Refusal(`"${branch}" tiene commits que no entraron en la fusión.`);

		const report = [];
		if (git.run("branch", "--show-current") === branch) git.run("switch", "--quiet", integration);
		if (git.run("branch", "--show-current") === integration && git.attempt("merge", "--quiet", "--ff-only", target) === null) report.push(`Aviso: "${integration}" local tiene commits propios; no se actualizó.`);
		if (local) {
			// La fusión ya está comprobada arriba; -d exigiría además que integración local esté al día.
			git.run("branch", "--quiet", "-D", branch);
			report.push(`Rama local borrada: ${branch}`);
		}
		const remote = git.run("ls-remote", "--heads", "origin", `refs/heads/${branch}`).split(/\s/)[0];
		if (remote && !isMerged(remote)) report.push(`Aviso: la rama remota tiene commits sin fusionar; no se borró.`);
		else if (remote) {
			// Solo se borra si sigue en el commit comprobado.
			const { status, err } = git.execute(["push", "--quiet", `--force-with-lease=refs/heads/${branch}:${remote}`, "origin", `:refs/heads/${branch}`]);
			report.push(status !== 0 ? `Aviso: no se pudo borrar la rama remota (${err.split("\n")[0]}).` : `Rama remota borrada: ${branch}`);
		}
		git.attempt("update-ref", "-d", testedRef(spec));

		const { issue } = spec.fields;
		const { state } = JSON.parse(callGh(root, "issue", "view", issue, "--json", "state"));
		if (state === "OPEN") callGh(root, "issue", "close", issue);
		gh(root, "issue", "edit", issue, "--remove-label", "needs-human");
		report.push(`Issue ${issue} cerrado`);

		const detail = privateFile(project, spec);
		if (fs.existsSync(detail)) {
			const kept = keepFindings(readText(detail), findingsOf(spec).filter((finding) => finding.state === "aceptado").map(({ id }) => id));
			if (kept) fs.writeFileSync(detail, kept);
			else fs.rmSync(detail);
			report.push(kept ? "Detalle privado: solo queda el de los riesgos aceptados" : "Detalle privado borrado");
		}
		return report.join("\n");
	},
};

runCli(USAGE, ([name, id, ...rest]) => {
	if (!Object.hasOwn(commands, name ?? "") || !id || rest.length) throw new UsageError();
	const project = openProject();
	// Al retomar clean desde integración, la spec llega con la fusión.
	if (name === "clean" && project.git.run("branch", "--show-current") === project.integration) project.git.attempt("merge", "--quiet", "--ff-only", project.target);
	return commands[name](project, project.load(id));
});
