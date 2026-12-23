// Acceso al proyecto donde se usa el plugin: configuración y git.
import fs from "node:fs";
import path from "node:path";
import { runCommand } from "./command.mjs";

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

const KEYS = {
	"": ["version", "language", "branches", "commands", "rules", "review", "merge", "models"],
	branches: ["integration", "production"],
	commands: ["test", "audit"],
	review: ["maxRounds"],
	merge: ["auto"],
	models: ["claude", "codex"],
};
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// Un campo mal escrito se rechaza: ignorarlo haría creer que está activo.
const shapeProblems = (config) => Object.entries(KEYS).flatMap(([section, keys]) => {
	const value = section ? config[section] : config;
	if (value === undefined) return [];
	if (!isObject(value)) return [`nexandra.json: ${section} debe ser un objeto.`];
	return Object.keys(value).filter((key) => !keys.includes(key))
		.map((key) => `nexandra.json: campo desconocido "${section ? `${section}.` : ""}${key}".`);
});

export const parseConfig = (text) => {
	let config;
	try {
		config = JSON.parse(text);
	} catch (error) {
		throw new Refusal(`nexandra.json no es JSON válido: ${error.message}`);
	}
	if (!isObject(config)) throw new Refusal("nexandra.json debe ser un objeto.");
	const problems = shapeProblems(config);
	const maxRounds = config?.review?.maxRounds ?? 3;
	if (config?.version !== 1) problems.push("nexandra.json: version debe ser 1.");
	if (!config?.branches?.integration) problems.push("nexandra.json: falta branches.integration.");
	if (!config?.commands?.test) problems.push("nexandra.json: falta commands.test.");
	if (!Number.isInteger(maxRounds) || maxRounds < 1) problems.push("nexandra.json: review.maxRounds debe ser un entero mayor que 0.");
	for (const [name, branch] of Object.entries(isObject(config.branches) ? config.branches : {})) {
		if (typeof branch !== "string" || !/^[\w][\w./-]*$/.test(branch)) problems.push(`nexandra.json: branches.${name} no es un nombre de rama válido.`);
	}
	for (const [name, command] of Object.entries(isObject(config.commands) ? config.commands : {})) {
		if (typeof command !== "string" || !command.trim()) problems.push(`nexandra.json: commands.${name} debe ser un comando.`);
	}
	if (config.merge?.auto !== undefined && typeof config.merge.auto !== "boolean") problems.push("nexandra.json: merge.auto debe ser true o false.");
	if (config.rules !== undefined && !(isObject(config.rules)
		&& Object.values(config.rules).every((files) => Array.isArray(files) && files.every((file) => typeof file === "string")))) {
		problems.push("nexandra.json: cada área de rules debe ser una lista de archivos.");
	}
	if (problems.length) throw new Refusal(problems);
	return { ...config, review: { ...config.review, maxRounds } };
};

export const loadConfig = (root) => parseConfig(readText(path.join(root, "nexandra.json")));

export const createGit = (root) => {
	const execute = (args) => {
		const result = runCommand("git", ["-c", "core.quotepath=false", ...args], { cwd: root });
		if (result.error === "ENOENT") throw new Refusal("No se encontró git.");
		if (result.error === "EPERM") throw new Refusal("El sandbox no permite ejecutar git. Ejecutar este comando con permiso de escritura o fuera del sandbox.");
		if (result.error) throw new Error(`git ${args[0]}: ${result.error}`);
		return result;
	};
	const run = (...args) => {
		const { status, out, err } = execute(args);
		if (status !== 0) throw new Refusal(`git ${args[0]} falló: ${err}`);
		return out;
	};
	// null si git responde con error (rama o archivo inexistente, sin coincidencias).
	const attempt = (...args) => {
		const { status, out } = execute(args);
		return status === 0 ? out : null;
	};
	return { run, attempt, execute };
};
