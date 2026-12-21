import assert from "node:assert/strict";
import test from "node:test";
import { captureInFiles, runCommand } from "../plugins/nexandra/scripts/lib/command.mjs";

const SCRIPT = 'console.log("salida ñ"); console.error("error"); process.exit(3)';

test("las dos formas de capturar dan el mismo resultado", () => {
	const expected = { status: 3, error: undefined, out: "salida ñ", err: "error" };
	assert.deepEqual(runCommand(process.execPath, ["-e", SCRIPT]), expected);
	assert.deepEqual(captureInFiles(process.execPath, ["-e", SCRIPT]), expected);
});

test("un programa inexistente da ENOENT", () => {
	assert.equal(runCommand("nexandra-no-existe", []).error, "ENOENT");
});
