import assert from "node:assert/strict";
import test from "node:test";
import { repoAt, SPEC } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);
const finding = (repo, line) => repo.write(SPEC, `${repo.read(SPEC).trimEnd()}\n${line}\n`);
const addTask = (repo, line) => repo.edit(SPEC, "\n## Revisión", `${line}\n\n## Revisión`);

test("review exige tareas, pruebas y commits", (t) => {
	const repo = repoAt(t, "executing");
	refused(repo.state("review", "43"), /cambios sin commit/);
	repo.write("reporte.test.js", 'test("43/R-01 · csv");\ntest("143/R-02 · otra spec");\n');
	repo.write("notas.md", "43/R-02\n");
	repo.commit();
	refused(repo.state("review", "43"), /T-01 no está terminada[\s\S]*R-02 no tiene una prueba/);
	assert.doesNotMatch(repo.state("review", "43").out, /R-01 no tiene/);
});

test("recorrido completo: validar, seguridad y pass", (t) => {
	const repo = repoAt(t, "reviewing");
	refused(repo.state("result", "43", "seguridad", "aprobado"), /después de validar/);
	refused(repo.state("pass", "43"), /Validar no está aprobado[\s\S]*Seguridad no está aprobado/);
	accepted(repo.state("result", "43", "validar", "aprobado"));
	accepted(repo.state("result", "43", "seguridad", "aprobado"));
	accepted(repo.state("pass", "43"));
	assert.match(repo.read(SPEC), /^status: reviewed$/m);
	assert.match(repo.read(SPEC), /^reviewed_commit: [0-9a-f]{40}$/m);
});

test("un cambio de código invalida lo revisado; uno en la spec no", (t) => {
	const repo = repoAt(t, "reviewing");
	accepted(repo.state("result", "43", "validar", "aprobado"));
	repo.commit();
	accepted(repo.state("result", "43", "seguridad", "aprobado"));
	repo.write("codigo.js", "1;\n");
	refused(repo.state("pass", "43"), /cambios sin commit/);
	repo.commit();
	refused(repo.state("pass", "43"), /cambió después de "Validar"/);
	refused(repo.state("result", "43", "seguridad", "aprobado"), /Repetir validar/);
	accepted(repo.state("result", "43", "validar", "aprobado"));
	refused(repo.state("pass", "43"), /Seguridad no está aprobado/);
});

test("las correcciones exigen hallazgo y tarea, y tienen límite", (t) => {
	const repo = repoAt(t, "reviewing", { config: { review: { maxRounds: 1 } } });
	refused(repo.state("correct", "43"), /No hay hallazgos abiertos/);
	refused(repo.state("result", "43", "validar", "falla"), /al menos un hallazgo/);
	finding(repo, "- **H-01 · alta · abierto** · Se reforzó el control de acceso.");
	refused(repo.state("result", "43", "validar", "aprobado"), /Hay hallazgos abiertos: H-01/);
	accepted(repo.state("result", "43", "validar", "falla"));
	refused(repo.state("correct", "43"), /H-01 no tiene una tarea pendiente/);
	addTask(repo, "- [ ] **T-03 · Corregir** (H-01)");
	accepted(repo.state("correct", "43"));
	assert.match(repo.read(SPEC), /^round: 1$/m);

	repo.edit(SPEC, "- [ ] **T-03", "- [x] **T-03");
	repo.commit();
	accepted(repo.state("review", "43"));
	assert.match(repo.read(SPEC), /- Validar: pendiente/);
	assert.match(repo.read(SPEC), /H-01 · alta · abierto/);
	addTask(repo, "- [ ] **T-04 · Otra vez** (H-01)");
	refused(repo.state("correct", "43"), /Se completaron las 1 rondas/);
});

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
