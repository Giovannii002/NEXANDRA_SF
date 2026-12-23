// Lo común a cerrar una spec o un parche: comprobar la rama, publicar su PR, fusionarlo y limpiar.
//
// Un cambio (`change`) lleva:
//   branch, base    rama propia y rama de destino del PR
//   issue           número, o "" si no tiene
//   reviewed        commit revisado, o null si su tipo no lleva revisión
//   findings        hallazgos con id, severity y state
//   detail          archivo privado con el detalle de los hallazgos
//   prose           texto que se publica fuera del código
//   manual          motivos propios por los que solo lo fusiona la persona
import fs from "node:fs";
import { refuseIf } from "./cli.mjs";
import { runCommand } from "./command.mjs";
import { callGh, gh, mergeSummary, quiet, withBodyFile, wrapSummary } from "./github.mjs";
import { CODE, requireCommitted } from "./guards.mjs";
import { keepFindings, leakedFindings } from "./leaks.mjs";
import { parseConfig, readText, Refusal } from "./project.mjs";
import { createProject } from "./workspace.mjs";

const SETTLE_MS = 2 * 60_000;
const PR_FIELDS = "number,url,state,isDraft,isCrossRepository,baseRefName,headRefOid,body,updatedAt,mergeable,mergeStateStatus,statusCheckRollup";
const testedRef = ({ branch }) => `refs/nexandra/tested/${branch}`;
const targetOf = ({ base }) => `origin/${base}`;

export const fetchBranch = ({ git }, name) => {
	if (git.attempt("fetch", "--quiet", "origin", name) === null) throw new Refusal(`No se pudo traer "${name}" desde origin.`);
};

export const openProject = () => {
	const project = createProject();
	const { config, git } = project;
	const { integration } = config.branches;
	if (git.attempt("remote", "get-url", "origin") === null) throw new Refusal('No hay un remoto "origin".');
	fetchBranch(project, integration);
	const target = `origin/${integration}`;
	// La configuración que manda es la de integración: un cambio no puede elegir su destino ni habilitar su fusión.
	const trusted = parseConfig(git.run("show", `${target}:nexandra.json`));
	if (trusted.branches.integration !== integration) throw new Refusal(`En "${target}", la rama de integración es "${trusted.branches.integration}", no "${integration}".`);
	return { ...project, integration, target, trusted };
};

const cleanMerge = (git, ours, theirs) => {
	const { status, out, err } = git.execute(["merge-tree", "--write-tree", "--no-messages", ours, theirs]);
	if (status !== 0 && status !== 1) throw new Refusal(`git merge-tree falló: ${err}`);
	return { conflicts: status === 1, tree: out.split("\n")[0] };
};

// Código que no viene ni de lo revisado ni de una fusión limpia con la rama de destino.
const unreviewed = ({ git }, change) => {
	const { reviewed } = change;
	if (reviewed === null) {
		const merges = git.run("rev-list", "--merges", "--parents", `${targetOf(change)}..HEAD`).split("\n").filter(Boolean);
		return { files: [], conflicts: merges.some((line) => cleanMerge(git, ...line.split(" ").slice(1, 3)).conflicts) };
	}
	if (!/^[0-9a-f]{40,64}$/.test(reviewed ?? "") || git.attempt("merge-base", "--is-ancestor", reviewed, "HEAD") === null) throw new Refusal("El commit revisado no está en esta rama. Repetir la revisión.");
	const { conflicts, tree } = cleanMerge(git, reviewed, targetOf(change));
	return { conflicts, files: git.run("diff", "--name-only", tree, "HEAD", ...CODE).split("\n").filter(Boolean) };
};

// `problems` son los propios del tipo de cambio; se informan junto con los comunes.
export const requireReady = (project, change, { again, problems = [] }) => {
	const { git } = project;
	const target = targetOf(change);
	requireCommitted(project);
	if (git.attempt("merge-base", "--is-ancestor", target, "HEAD") === null) throw new Refusal(`Falta traer lo nuevo de "${target}" a esta rama.`);

	const { conflicts, files } = unreviewed(project, change);
	const range = `${target}..HEAD`;
	const changed = git.run("log", "--format=", "--name-only", range).split("\n");
	const hasDetail = fs.existsSync(change.detail);
	const leaks = hasDetail ? leakedFindings(readText(change.detail), `${git.run("log", "-p", "--cc", "--format=%B", range)}\n${change.prose}`,
		`${git.run("log", "--format=%B", range)}\n${change.prose}`) : [];
	refuseIf([
		...(files.length ? [`Este código cambió después de la revisión. Volver a revisar${again}:\n  ${files.join("\n  ")}`] : []),
		...problems,
		...(changed.some((file) => file.startsWith(".nexandra/private/")) ? ["Hay archivos de .nexandra/private/ en los commits."] : []),
		...leaks.map((id) => `Los commits o el texto que se publica repiten el detalle privado de ${id}.`),
	]);
	const unchecked = change.findings.length && !hasDetail;
	return { conflicts, note: unchecked ? "\nAviso: no está el detalle privado de los hallazgos; no se pudo comprobar que no se publique." : "" };
};

export const findPr = ({ root }, { branch }) => {
	const found = JSON.parse(callGh(root, "pr", "list", "--head", branch, "--state", "all", "--json", PR_FIELDS))
		.filter((pr) => !pr.isCrossRepository);
	return found.find(({ state }) => state === "OPEN") ?? found.find(({ state }) => state === "MERGED") ?? found[0];
};

const requireOpenPr = (change, pr) => {
	if (pr.state === "MERGED") throw new Refusal(`El PR ya está fusionado: ${pr.url}. Sigue ${change.afterMerge ?? "clean"}.`);
	if (pr.state !== "OPEN") throw new Refusal(`El PR se cerró sin fusionar: ${pr.url}. Decide la persona.`);
	if (pr.baseRefName !== change.base) throw new Refusal(`El PR va a "${pr.baseRefName}", no a "${change.base}": ${pr.url}`);
};

export const requireMergedPr = (change, pr) => {
	if (pr?.state !== "MERGED") throw new Refusal(`El PR no está fusionado${pr ? `: ${pr.url}` : "."}`);
	if (pr.baseRefName !== change.base) throw new Refusal(`El PR se fusionó en "${pr.baseRefName}", no en "${change.base}".`);
};

// Solo cuántos hallazgos hubo y su estado: el PR es público.
export const reviewSummary = (round, findings) => {
	const counts = new Map();
	for (const { severity, state } of findings) counts.set(`${severity} · ${state}`, (counts.get(`${severity} · ${state}`) ?? 0) + 1);
	return [`- Rondas de corrección: ${round || 0}`, ...(counts.size ? [...counts].map(([kind, count]) => `- Hallazgos ${kind}: ${count}`) : ["- Sin hallazgos"])];
};

const runTests = ({ root, config, git }, change) => {
	const { status, out, err, error } = runCommand(config.commands.test, [], { cwd: root, shell: true });
	if (status !== 0) throw new Refusal(`Las pruebas fallan (${config.commands.test}):\n${`${out}\n${err || error || ""}`.trim().split("\n").slice(-40).join("\n")}`);
	requireCommitted({ git });
	git.run("update-ref", testedRef(change), "HEAD");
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
const mergeConditions = (project, change, pr, { conflicts }) => {
	const { git, trusted } = project;
	const { production } = trusted.branches;
	const checks = (pr.statusCheckRollup ?? []).map(checkState);
	const settled = ageOf(pr.updatedAt) >= SETTLE_MS;
	const hasWorkflows = Boolean(git.run("ls-files", ".github/workflows"));
	const person = [
		...(trusted.merge?.auto === true ? [] : ["El proyecto no tiene habilitada la fusión automática."]),
		...(production ? [] : ["nexandra.json no declara branches.production."]),
		...(production === change.base ? ["La rama de destino es la de producción."] : []),
		...change.manual,
		...(change.findings.some(({ state }) => state === "aceptado") ? ["Se aceptaron riesgos durante la revisión."] : []),
		...(conflicts ? [`Hubo conflictos al traer lo nuevo de "${change.base}".`] : []),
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

// `check` es la comprobación completa del tipo de cambio; devuelve lo mismo que requireReady.
export const publishPr = (project, change, check, { title, body }) => {
	const { root, git } = project;
	const previous = findPr(project, change);
	if (previous) requireOpenPr(change, previous);
	const { note } = check();
	runTests(project, change);
	git.run("push", "--quiet", "--set-upstream", "origin", `HEAD:refs/heads/${change.branch}`);
	return withBodyFile(mergeSummary(previous?.body ?? "", wrapSummary(body)), (file) => {
		if (previous) {
			callGh(root, "pr", "edit", String(previous.number), "--body-file", file);
			return `PR actualizado: ${previous.url}${note}`;
		}
		const url = callGh(root, "pr", "create", "--base", change.base, "--head", change.branch, "--title", quiet(title), "--body-file", file).split("\n").at(-1);
		return `PR creado: ${url}${note}`;
	});
};

export const mergePr = (project, change, check) => {
	const { root, git } = project;
	const pr = findPr(project, change);
	if (!pr) throw new Refusal("No hay un PR. Ejecutar publish.");
	requireOpenPr(change, pr);
	const ready = check();
	const head = git.run("rev-parse", "HEAD");
	if (pr.headRefOid !== head || git.attempt("rev-parse", "--verify", "--quiet", testedRef(change)) !== head) throw new Refusal("El PR no tiene el último commit probado. Ejecutar publish.");

	const { person, wait } = mergeConditions(project, change, pr, ready);
	if (person.length) {
		const [kind, number] = change.issue ? ["issue", change.issue] : ["pr", String(pr.number)];
		const label = gh(root, kind, "edit", number, "--add-label", "needs-human");
		throw new Refusal([`El PR queda para la persona: ${pr.url}`, ...person, ...(label.ok ? [] : [`Aviso: no se pudo etiquetar el ${kind === "pr" ? "PR" : "issue"} ${number}.`])]);
	}
	if (wait.length) throw new Refusal(["Esperar y repetir merge.", ...wait]);
	// Sin --admin: las protecciones de la rama siempre mandan.
	callGh(root, "pr", "merge", String(pr.number), "--merge", "--match-head-commit", head);
	if (findPr(project, change)?.state !== "MERGED") throw new Refusal(`GitHub aceptó la fusión, pero aún no termina: ${pr.url}. Comprobarla antes de clean.`);
	return `PR fusionado: ${pr.url}`;
};

// Borra la rama local y la remota solo si todo lo suyo entró en la fusión.
export const dropBranch = (project, change) => {
	const { git, integration, target } = project;
	const { branch } = change;
	const pr = findPr(project, change);
	requireMergedPr(change, pr);
	requireCommitted(project);
	const isMerged = (commit) => commit === pr.headRefOid || git.attempt("merge-base", "--is-ancestor", commit, targetOf(change)) !== null;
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
	git.attempt("update-ref", "-d", testedRef(change));
	return report;
};

// Cierra el issue y borra el detalle privado, salvo el de los riesgos aceptados.
export const finish = ({ root }, { issue, detail, findings }) => {
	const report = [];
	if (issue) {
		const { state } = JSON.parse(callGh(root, "issue", "view", issue, "--json", "state"));
		if (state === "OPEN") callGh(root, "issue", "close", issue);
		gh(root, "issue", "edit", issue, "--remove-label", "needs-human");
		report.push(`Issue ${issue} cerrado`);
	}
	if (fs.existsSync(detail)) {
		const kept = keepFindings(readText(detail), findings.filter(({ state }) => state === "aceptado").map(({ id }) => id));
		if (kept) fs.writeFileSync(detail, kept);
		else fs.rmSync(detail);
		report.push(kept ? "Detalle privado: solo queda el de los riesgos aceptados" : "Detalle privado borrado");
	}
	return report;
};
