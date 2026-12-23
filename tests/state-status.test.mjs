import assert from "node:assert/strict";
import test from "node:test";
import { repoAt, SPEC } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);
const finding = (repo, line) => repo.write(SPEC, `${repo.read(SPEC).trimEnd()}\n${line}\n`);

test("un hallazgo mal escrito no pasa inadvertido", (t) => {
	const repo = repoAt(t, "reviewing");
	finding(repo, "- H-01 grave, abierto");
	refused(repo.state("result", "43", "validar", "aprobado"), /H-xx que no siguen el formato/);
});

test("aceptar un riesgo exige su decisión y no permite cambiar el plan", (t) => {
	const repo = repoAt(t, "reviewing");
	finding(repo, "- **H-01 · baja · aceptado** · Riesgo conocido (D-02).");
	refused(repo.state("accept-risk", "43"), /H-01 no cita una decisión/);
	repo.edit(SPEC, "\n## Tareas", "- **D-02 · Riesgo aceptado.** Impacto bajo.\n\n## Tareas");
	refused(repo.state("result", "43", "validar", "aprobado"), /El plan cambió/);
	repo.edit(SPEC, "Sale en CSV", "Sale en PDF");
	refused(repo.state("accept-risk", "43"), /cambió otra parte del plan/);
	repo.edit(SPEC, "Sale en PDF", "Sale en CSV");
	accepted(repo.state("accept-risk", "43"));
	accepted(repo.state("result", "43", "validar", "aprobado"));
});

test("status muestra otras ramas, bloqueos y specs fusionadas", (t) => {
	const repo = repoAt(t, "reviewing");
	accepted(repo.state("block", "43", "falta decidir"));
	repo.commit();
	repo.git("switch", "-q", "dev");
	const rows = () => JSON.parse(repo.state("status", "--json").out);
	let [row] = rows();
	assert.equal(row.branch, "FEATURE/43-exportar-reporte");
	assert.equal(row.next, "sdd-review");
	assert.deepEqual(row.problems, ["falta decidir"]);

	repo.git("switch", "-q", "FEATURE/43-exportar-reporte");
	for (const args of [["unblock", "43"], ["result", "43", "validar", "aprobado"], ["result", "43", "seguridad", "aprobado"], ["pass", "43"]]) accepted(repo.state(...args));
	repo.commit();
	[row] = rows();
	assert.equal(row.merged, false);
	assert.equal(row.next, "sdd-close");
	repo.git("switch", "-q", "dev");
	repo.git("merge", "-q", "--no-ff", "-m", "fusión", "FEATURE/43-exportar-reporte");
	[row] = rows();
	assert.equal(row.merged, true);
	assert.match(repo.state("status", "43").out, /43-exportar-reporte · fusionada/);
});

test("status informa una spec dañada sin ocultar las demás", (t) => {
	const repo = repoAt(t, "approved");
	repo.write("specs/rota.md", "sin encabezado\n");
	const { code, out } = repo.state("status");
	assert.equal(code, 0, out);
	assert.match(out, /43-exportar-reporte · approved/);
	assert.match(out, /rota[\s\S]*falta el encabezado/);
});
