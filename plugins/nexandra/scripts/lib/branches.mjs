// Crea la rama de un cambio desde lo último de su rama base.
import { dirtyFiles } from "./guards.mjs";
import { Refusal } from "./project.mjs";

// `allowed` es el único archivo sin commit que puede llevarse a la rama nueva.
export const createBranch = ({ git }, { branch, base: name, allowed }) => {
	if (git.run("branch", "--show-current") === branch) return "";
	if (git.attempt("show-ref", "--verify", "--quiet", `refs/heads/${branch}`) !== null) throw new Refusal(`La rama "${branch}" ya existe. Cambiar a ella.`);
	const others = dirtyFiles(git).filter((line) => line.slice(3) !== allowed);
	if (others.length) throw new Refusal(`Hay cambios ajenos ${allowed ? "a la spec " : ""}sin commit:\n  ${others.join("\n  ")}`);

	const local = git.attempt("rev-parse", "--verify", "--quiet", `refs/heads/${name}`);
	let base = local && name;
	let note = "";
	if (git.attempt("remote", "get-url", "origin") !== null) {
		if (git.attempt("fetch", "--quiet", "origin", name) === null) note = ` Aviso: no se pudo actualizar "${name}" desde origin.`;
		const remote = `origin/${name}`;
		if (git.attempt("rev-parse", "--verify", "--quiet", `refs/remotes/${remote}`) !== null) {
			if (local && git.attempt("merge-base", "--is-ancestor", local, remote) === null) {
				throw new Refusal(`"${name}" tiene commits que no están en origin: entrarían en esta rama o se perderían de vista. Subirlos antes con su propio PR.`);
			}
			base = remote;
		}
	}
	if (!base) throw new Refusal(`No existe la rama "${name}".`);
	if (git.attempt("cat-file", "-e", `${base}:nexandra.json`) === null) throw new Refusal(`nexandra.json no está en "${base}". Integrarlo antes de empezar.`);
	// Sin esto, en Windows y Mac una rama "feature/…" existente convertiría "FEATURE/…" en minúsculas.
	git.run("pack-refs", "--all");
	git.run("switch", "--quiet", "--no-track", "-c", branch, base);
	return note;
};
