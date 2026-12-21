// Acceso al proyecto donde se usa el plugin: configuración y git.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

// Rechazo esperado: se muestra a la persona sin traza.
export class Refusal extends Error {
	constructor(problems) {
		super([problems].flat().join("\n"));
		this.problems = [problems].flat();
	}
}

const decoder = new TextDecoder("utf-8", { fatal: true });

// Lee UTF-8 y rechaza texto dañado en lugar de propagarlo.
export const readText = (file) => {
	let text;
	try {
		text = decoder.decode(fs.readFileSync(file)).replace(/\r\n/g, "\n");
	} catch (error) {
		if (error.code === "ENOENT") throw new Refusal(`No existe ${file}.`);
		throw new Refusal(`${file} no está en UTF-8.`);
	}
	// U+FFFD, o UTF-8 leído como Latin-1 o Windows-1252 ("Ã³", "Â·", "â€").
	const line = text.split("\n").findIndex((value) => /\uFFFD|[ÃÂ][\u0080-\u00BF\u2010-\u20AC]|â€/.test(value));
	if (line >= 0) throw new Refusal(`${file}:${line + 1} tiene acentos dañados. Corregirlo y guardarlo en UTF-8.`);
	return text;
};

export const findRoot = (from = process.cwd()) => {
	for (let folder = path.resolve(from); ; folder = path.dirname(folder)) {
		if (fs.existsSync(path.join(folder, "nexandra.json"))) return folder;
		if (folder === path.dirname(folder)) throw new Refusal("No se encontró nexandra.json. Preparar el proyecto con sdd-init.");
	}
};

export const loadConfig = (root) => {
	const file = path.join(root, "nexandra.json");
	let config;
	try {
		config = JSON.parse(readText(file));
	} catch (error) {
		if (error instanceof Refusal) throw error;
		throw new Refusal(`nexandra.json no es JSON válido: ${error.message}`);
	}
	const problems = [];
	const maxRounds = config?.review?.maxRounds ?? 3;
	if (config?.version !== 1) problems.push("nexandra.json: version debe ser 1.");
	if (!config?.branches?.integration) problems.push("nexandra.json: falta branches.integration.");
	if (!config?.commands?.test) problems.push("nexandra.json: falta commands.test.");
	if (!Number.isInteger(maxRounds) || maxRounds < 1) problems.push("nexandra.json: review.maxRounds debe ser un entero mayor que 0.");
	if (problems.length) throw new Refusal(problems);
	return { ...config, review: { ...config.review, maxRounds } };
};

export const createGit = (root) => {
	const run = (...args) => execFileSync("git", ["-c", "core.quotepath=false", ...args], {
		cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
	}).trimEnd();
	// null si git responde con error (rama o archivo inexistente, sin coincidencias).
	const attempt = (...args) => {
		try {
			return run(...args);
		} catch (error) {
			if (typeof error.status === "number") return null;
			throw error;
		}
	};
	return { run, attempt };
};
