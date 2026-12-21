// Specs del proyecto en la carpeta actual.
import fs from "node:fs";
import path from "node:path";
import { createGit, findRoot, loadConfig, readText, Refusal } from "./project.mjs";
import { formatSpec, parseSpec } from "./spec.mjs";

const NOT_SPECS = ["README.md", "lessons.md"];

export const createProject = () => {
	const root = findRoot();
	const config = loadConfig(root);
	const git = createGit(root);
	const folder = path.join(root, "specs");

	const listFiles = () => (fs.existsSync(folder) ? fs.readdirSync(folder) : [])
		.filter((file) => file.endsWith(".md") && !NOT_SPECS.includes(file));

	const load = (id) => {
		const name = String(id).replaceAll("\\", "/").replace(/^.*\//, "").replace(/\.md$/, "");
		const found = listFiles().filter((file) => file === `${name}.md` || (/^\d+$/.test(name) && file.startsWith(`${name}-`)));
		if (!found.length) throw new Refusal(`No se encontró la spec "${id}" en la rama actual.`);
		if (found.length > 1) throw new Refusal(`Hay varias specs con el número ${name}: ${found.join(", ")}.`);
		const specName = found[0].replace(/\.md$/, "");
		return parseSpec(readText(path.join(folder, found[0])), specName);
	};

	const save = (spec) => fs.writeFileSync(path.join(folder, `${spec.name}.md`), formatSpec(spec));

	return { root, config, git, folder, listFiles, load, save };
};
