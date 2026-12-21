import assert from "node:assert/strict";
import test from "node:test";
import { createRepo, FULL, MINOR, repoAt, SPEC } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);

test("approve numera el archivo y guarda la huella", (t) => {
	const repo = repoAt(t, "approved");
	assert.equal(repo.exists("specs/exportar-reporte.md"), false);
	assert.match(repo.read(SPEC), /^status: approved$/m);
	assert.match(repo.read(SPEC), /^issue: 43$/m);
	assert.match(repo.read(SPEC), /^approved_hash: [0-9a-f]{16}\.[0-9a-f]{16}$/m);
	assert.match(repo.read(SPEC), /- Validar: pendiente\n- Seguridad: pendiente/);
});

test("approve acepta una spec completa y sensible", (t) => {
	repoAt(t, "approved", { spec: FULL.replace("sensitive: false", "sensitive: true") });
});

test("approve rechaza un plan incompleto y no toca el archivo", (t) => {
	const cases = [
		["preguntas abiertas", MINOR.replace("## Alcance", "## Preguntas\n\n- **Q-01 · ¿Quién?**\n\n## Alcance"), /preguntas abiertas/],
		["sección vacía", MINOR.replace("Solo el reporte mensual.", "<!-- pendiente -->"), /"Alcance" falta o está vacía/],
		["regla sin tarea", MINOR.replace("(R-02)", ""), /R-02 no tiene una tarea/],
		["regla inexistente", MINOR.replace("(R-02)", "(R-02, R-09)"), /cita R-09/],
		["regla mal escrita", MINOR.replace("- **R-02 · Vacío.**", "- R-02 Vacío."), /no siguen el formato/],
		["regla repetida", MINOR.replace("**R-02 ·", "**R-01 ·"), /R-01 está repetido/],
		["menor y sensible", MINOR.replace("sensitive: false", "sensitive: true"), /no puede ser un ajuste menor/],
		["menor con datos", MINOR.replace("## Tareas", "## Datos\n\nUna tabla.\n\n## Tareas"), /"Datos" es de una spec completa/],
		["completa sin flujo", MINOR.replace("size: minor", "size: full"), /"Flujo" falta/],
		["sin tamaño", MINOR.replace("size: minor\n", ""), /size debe ser/],
		["sección repetida", `${MINOR}\n## Reglas\n`, /"Reglas" está repetida/],
	];
	const repo = createRepo(t);
	for (const [name, text, pattern] of cases) {
		assert.notEqual(text, MINOR, name);
		repo.write("specs/exportar-reporte.md", text);
		refused(repo.state("approve", "exportar-reporte", "--issue", "43"), pattern);
		assert.equal(repo.read("specs/exportar-reporte.md"), text, name);
	}
});

test("approve exige un issue válido y libre", (t) => {
	const repo = repoAt(t, "approved");
	repo.write("specs/otra.md", MINOR);
	refused(repo.state("approve", "otra"), /Falta el número de issue/);
	refused(repo.state("approve", "otra", "--issue", "abc"), /Falta el número de issue/);
	refused(repo.state("approve", "otra", "--issue", "43"), /Ya hay una spec con el issue 43/);
});

test("un ejemplo en un bloque de código no abre una sección", (t) => {
	repoAt(t, "approved", { spec: MINOR.replace("Solo el reporte mensual.", "Ejemplo:\n\n```md\n## Reglas\n- **R-07 · x**\n```") });
});

test("una regla tachada no necesita tarea", (t) => {
	repoAt(t, "approved", { spec: MINOR.replace("## Decisiones", "- ~~**R-03 · Vieja.**~~ Ya no aplica.\n\n## Decisiones") });
});

test("rechaza texto dañado, sin UTF-8 y configuración inválida", (t) => {
	const repo = createRepo(t);
	const approve = () => repo.state("approve", "exportar-reporte", "--issue", "43");
	repo.write("specs/exportar-reporte.md", MINOR.replace("Vacío", "VacÃ­o"));
	refused(approve(), /acentos dañados/);
	repo.write("specs/exportar-reporte.md", Buffer.from(MINOR, "latin1"));
	refused(approve(), /no está en UTF-8/);
	repo.write("nexandra.json", '{ "version": 1 }');
	refused(approve(), /falta branches\.integration[\s\S]*falta commands\.test/);
});

test("acepta finales de línea CRLF", (t) => {
	repoAt(t, "approved", { spec: MINOR.replaceAll("\n", "\r\n") });
});

test("start exige la rama de la spec y el plan intacto", (t) => {
	const repo = repoAt(t, "approved");
	refused(repo.state("start", "43"), /se necesita "FEATURE\/43-exportar-reporte"/);
	repo.git("switch", "-q", "-c", "FEATURE/43-exportar-reporte");
	const approved = repo.read(SPEC);
	for (const [from, to] of [["Sale en CSV", "Sale en PDF"], ["sensitive: false", "sensitive: true"], ["Es lo que usa", "Lo prefiere"]]) {
		repo.edit(SPEC, from, to);
		refused(repo.state("start", "43"), /El plan cambió/);
		repo.write(SPEC, approved);
	}
	accepted(repo.state("start", "43"));
});

test("reopen vuelve a borrador y permite aprobar con el mismo issue", (t) => {
	const repo = repoAt(t, "executing");
	accepted(repo.state("reopen", "43"));
	assert.match(repo.read(SPEC), /^approved_hash:$/m);
	repo.edit(SPEC, "Sale en CSV", "Sale en PDF");
	refused(repo.state("approve", "43", "--issue", "44"), /ya tiene el issue 43/);
	accepted(repo.state("approve", "43"));
});

test("una pausa detiene el avance hasta quitarla", (t) => {
	const repo = repoAt(t, "executing");
	accepted(repo.state("block", "43", "falta", "decidir"));
	refused(repo.state("review", "43"), /en pausa: falta decidir/);
	accepted(repo.state("unblock", "43"));
	refused(repo.state("unblock", "43"), /no está en pausa/);
});

test("un comando mal escrito sale con 2", (t) => {
	const repo = createRepo(t);
	for (const args of [[], ["otro"], ["toString"], ["approve"], ["block", "43"]]) assert.equal(repo.state(...args).code, 2, args.join(" "));
});
