// Ejecuta programas y captura su salida.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const toResult = ({ status, error }, out, err) => ({ status, error: error?.code, out: out.trimEnd(), err: err.trim() });

export const captureInFiles = (program, args, options) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "nexandra-cmd-"));
	const files = ["out", "err"].map((name) => path.join(folder, name));
	const handles = [];
	try {
		for (const file of files) handles.push(fs.openSync(file, "w"));
		const result = spawnSync(program, args, { ...options, stdio: ["ignore", ...handles] });
		return toResult(result, ...files.map((file) => fs.readFileSync(file, "utf8")));
	} finally {
		for (const handle of handles) fs.closeSync(handle);
		fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
	}
};

// El sandbox de Codex en Windows no permite las tuberías de Node (EPERM): ahí la salida pasa por archivos temporales.
export const runCommand = (program, args, options = {}) => {
	const result = spawnSync(program, args, { ...options, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
	if (result.error?.code !== "EPERM") return toResult(result, result.stdout ?? "", result.stderr ?? "");
	try {
		return captureInFiles(program, args, options);
	} catch (error) {
		if (!["EPERM", "EACCES"].includes(error.code)) throw error;
		return { status: null, error: "EPERM", out: "", err: "" };
	}
};
