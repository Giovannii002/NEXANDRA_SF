// Prepara un proyecto para el flujo. `detect` solo lee; `apply` crea lo que falte, sin sobrescribir.
import fs from "node:fs";
import path from "node:path";
import { runCommand } from "./lib/command.mjs";
import { createGit, loadConfig, Refusal } from "./lib/project.mjs";

const USAGE = `Uso: init.mjs detect
     init.mjs apply [--label] [--hook]`;
const PRIVATE = ".nexandra/private/";
const HOOK_MARK = "# nexandra: pre-push";
const LESSONS = `# Lecciones

Una línea por error confirmado que podría repetirse y cómo evitarlo. Las agrega \`sdd-close\`.
`;

const findRepo = () => {
	const root = createGit(process.cwd()).attempt("rev-parse", "--show-toplevel");
	if (!root) throw new Refusal("No hay un repositorio git en esta carpeta.");
	return path.resolve(root);
};

const gh = (root, ...args) => {
	const { status, error, out, err } = runCommand("gh", args, { cwd: root, timeout: 20_000 });
	return { ok: status === 0, missing: error === "ENOENT", out: status === 0 ? out : err || error || "sin respuesta" };
};

const hookState = (root, git) => {
	const file = path.resolve(root, git.run("rev-parse", "--git-path", "hooks/pre-push"));
	const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
	const ours = text?.includes(HOOK_MARK) ?? false;
	// Con core.hooksPath, los hooks son del proyecto o de una herramienta como husky.
	const foreign = !ours && (text !== null || Boolean(git.attempt("config", "core.hooksPath")));
	return { file, ours, foreign };
};

const detect = () => {
	const root = findRepo();
	const git = createGit(root);
	const refs = git.run("for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin").split("\n").filter(Boolean);
	const names = [...new Set(refs.map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, "")))].filter((name) => name !== "HEAD");
	const hasRemote = git.attempt("remote", "get-url", "origin") !== null;
	const auth = gh(root, "auth", "status");
	const repo = hasRemote && auth.ok ? gh(root, "repo", "view", "--json", "nameWithOwner,visibility") : null;
	const { ours, foreign } = hookState(root, git);
	return JSON.stringify({
		root,
		configured: fs.existsSync(path.join(root, "nexandra.json")),
		branches: {
			current: git.run("branch", "--show-current"),
			default: git.attempt("symbolic-ref", "--short", "refs/remotes/origin/HEAD")?.replace(/^origin\//, "") ?? null,
			all: names.slice(0, 50),
			conflicting: names.filter((name) => /^(feature|fix|hotfix|refactor|chore)\//i.test(name) && !/^[A-Z]+\//.test(name)),
		},
		github: {
			installed: !auth.missing,
			authenticated: auth.ok,
			remote: hasRemote,
			repo: repo?.ok ? JSON.parse(repo.out) : null,
		},
		hooks: { installed: ours, foreign },
	}, null, 2);
};

const hookScript = (branches) => `#!/bin/sh
${HOOK_MARK}
# El código entra a estas ramas solo por PR. Se permite crearlas en el remoto.
# Lo genera sdd-init a partir de nexandra.json; volver a ejecutarla si cambian las ramas.

status=0
while read -r local_ref local_sha remote_ref remote_sha; do
	case "$remote_ref" in
		${branches.map((name) => `refs/heads/${name}`).join(" | ")})
			case "$remote_sha" in
				*[!0]*) ;;
				*) continue ;;
			esac
			echo "pre-push: push directo a '\${remote_ref#refs/heads/}' bloqueado. Subir otra rama y abrir un PR." >&2
			status=1
			;;
	esac
done
exit $status
`;

const apply = ({ label, hook }) => {
	const root = findRepo();
	const git = createGit(root);
	const config = loadConfig(root);
	const rules = Object.values(config.rules ?? {}).flat();
	const missing = rules.filter((file) => !fs.existsSync(path.join(root, file)));
	if (missing.length) throw new Refusal(missing.map((file) => `nexandra.json: no existe la regla ${file}.`));

	const report = [];
	const lessons = path.join(root, "specs", "lessons.md");
	if (fs.existsSync(lessons)) report.push("Ya existía: specs/lessons.md");
	else {
		fs.mkdirSync(path.dirname(lessons), { recursive: true });
		fs.writeFileSync(lessons, LESSONS);
		report.push("Creado: specs/lessons.md");
	}

	if (git.attempt("check-ignore", "-q", `${PRIVATE}x`) !== null) report.push(`Ya ignorado: ${PRIVATE}`);
	else {
		const ignore = path.join(root, ".gitignore");
		const text = fs.existsSync(ignore) ? fs.readFileSync(ignore, "utf8") : "";
		const eol = text.includes("\r\n") ? "\r\n" : "\n";
		fs.appendFileSync(ignore, `${text && !text.endsWith("\n") ? eol : ""}${PRIVATE}${eol}`);
		report.push(`Agregado a .gitignore: ${PRIVATE}`);
	}

	if (hook) {
		const { file, foreign } = hookState(root, git);
		const branches = [...new Set([config.branches.integration, config.branches.production].filter(Boolean))];
		if (foreign) report.push("Pendiente: ya hay hooks de git; no se reemplazaron.");
		else {
			try {
				fs.mkdirSync(path.dirname(file), { recursive: true });
				fs.writeFileSync(file, hookScript(branches), { mode: 0o755 });
			} catch (error) {
				if (!["EPERM", "EACCES"].includes(error.code)) throw error;
				throw new Refusal([`Sin permiso para escribir ${file}. Repetir este comando con permiso; lo ya creado se conserva.`]);
			}
			report.push(`Hook pre-push: bloquea el push directo a ${branches.join(" y ")}; permite la primera subida de cada una`);
		}
	}

	if (label) {
		const result = gh(root, "label", "create", "needs-human", "--description", "El flujo espera una decisión", "--color", "D93F0B");
		if (result.ok) report.push("Etiqueta creada: needs-human");
		else if (/already exists/i.test(result.out)) report.push("Ya existía: etiqueta needs-human");
		else report.push(`Pendiente: no se pudo crear la etiqueta needs-human (${result.out.split("\n")[0]})`);
	}
	return report.join("\n");
};

const [command, ...flags] = process.argv.slice(2);
const valid = (command === "detect" && !flags.length) || (command === "apply" && flags.every((flag) => ["--label", "--hook"].includes(flag)));
try {
	if (valid) console.log(command === "detect" ? detect() : apply({ label: flags.includes("--label"), hook: flags.includes("--hook") }));
	else {
		console.error(USAGE);
		process.exitCode = 2;
	}
} catch (error) {
	if (!(error instanceof Refusal)) throw error;
	console.error(`Rechazado:\n${error.problems.map((problem) => `- ${problem}`).join("\n")}`);
	process.exitCode = 1;
}
