import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createRepo, FULL, MINOR, SPEC } from "./helpers.mjs";

const refused = ({ code, out }, pattern) => {
	assert.equal(code, 1, out);
	assert.match(out, pattern);
};
const accepted = ({ code, out }) => assert.equal(code, 0, out);
const DRAFT = "specs/exportar-reporte.md";

const setup = (t, spec = MINOR, issues = {}) => {
	const repo = createRepo(t);
	const db = path.join(repo.root, ".git", "gh.json");
	fs.writeFileSync(db, JSON.stringify({ next: 43, issues }));
	repo.env = { NEXANDRA_GH: fileURLToPath(new URL("./fake-gh.mjs", import.meta.url)), FAKE_GH_DB: db };
	repo.issues = () => JSON.parse(fs.readFileSync(db, "utf8")).issues;
	repo.write(DRAFT, spec);
	return repo;
};

test("publish crea el issue, guarda su número y approve lo usa", (t) => {
	const repo = setup(t);
	accepted(repo.run("issue", "publish", "exportar-reporte"));
	const { title, body } = repo.issues()[43];
	assert.equal(title, "Exportar reporte");
	assert.match(body, /### Objetivo\n\nExportar el reporte a CSV\./);
	assert.match(body, /- \[ \] T-01 · Exportar\n- \[ \] T-02 · Error sin datos\n/);
	accepted(repo.state("approve", "exportar-reporte"));
	assert.equal(repo.exists(SPEC), true);
});

test("publish no publica reglas, riesgos ni decisiones, ni notifica a nadie", (t) => {
	const repo = setup(t, FULL.replace("Ninguno especial.", "SECRETO de riesgo").replace("Solo el reporte mensual.", "Lo pidió @ana; ver `@map`."));
	accepted(repo.run("issue", "publish", "exportar-reporte"));
	const { body } = repo.issues()[43];
	assert.doesNotMatch(body, /SECRETO|R-0|D-0|usa el cliente/);
	assert.doesNotMatch(body, /@ana/);
	assert.match(body, /`@map`/);
});

test("repetir publish actualiza el mismo issue", (t) => {
	const repo = setup(t);
	accepted(repo.run("issue", "publish", "exportar-reporte"));
	accepted(repo.state("approve", "exportar-reporte"));
	repo.edit(SPEC, "- [ ] **T-01", "- [x] **T-01");
	accepted(repo.run("issue", "publish", "43"));
	assert.deepEqual(Object.keys(repo.issues()), ["43"]);
	assert.match(repo.issues()[43].body, /- \[x\] T-01[\s\S]*- \[ \] T-02/);
	assert.equal(repo.issues()[43].body.match(/### Objetivo/g).length, 1);
});

test("publish conserva el texto de un issue existente", (t) => {
	const repo = setup(t, MINOR, { 12: { title: "Original", body: "Texto de la persona.\r\n", state: "OPEN" } });
	accepted(repo.run("issue", "publish", "exportar-reporte", "--issue", "12"));
	accepted(repo.run("issue", "publish", "exportar-reporte"));
	const { title, body } = repo.issues()[12];
	assert.equal(title, "Original");
	assert.match(body, /^Texto de la persona\.\n\n<!-- nexandra:inicio -->/);
	assert.equal(body.match(/nexandra:inicio/g).length, 1);
	refused(repo.run("issue", "publish", "exportar-reporte", "--issue", "13"), /ya tiene el issue 12/);
});

test("publish rechaza un borrador incompleto, un issue cerrado y un PR", (t) => {
	const repo = setup(t, MINOR, { 7: { body: "", state: "CLOSED" }, 8: { body: "", state: "OPEN", kind: "pull" } });
	refused(repo.run("issue", "publish", "exportar-reporte", "--issue", "7"), /está cerrado/);
	refused(repo.run("issue", "publish", "exportar-reporte", "--issue", "8"), /no es un issue/);
	repo.write(DRAFT, MINOR.replace("(R-02)", ""));
	refused(repo.run("issue", "publish", "exportar-reporte"), /R-02 no tiene una tarea/);
	assert.deepEqual(Object.keys(repo.issues()), ["7", "8"]);
});

test("si GitHub falla, la spec no cambia y no se puede aprobar", (t) => {
	const repo = setup(t);
	repo.env.FAKE_GH_FAIL = "1";
	refused(repo.run("issue", "publish", "exportar-reporte"), /GitHub: sin conexión/);
	assert.equal(repo.read(DRAFT), MINOR);
	refused(repo.state("approve", "exportar-reporte"), /Falta el número de issue/);
});

test("pause y resume marcan la spec y el issue", (t) => {
	const repo = setup(t);
	accepted(repo.run("issue", "publish", "exportar-reporte"));
	accepted(repo.state("approve", "exportar-reporte"));
	accepted(repo.run("issue", "pause", "43", "elegir", "el separador"));
	assert.match(repo.read(SPEC), /^blocked: elegir el separador$/m);
	assert.deepEqual(repo.issues()[43].labels, ["needs-human"]);
	assert.deepEqual(repo.issues()[43].comments, ["Hace falta una decisión para continuar: elegir el separador"]);
	accepted(repo.run("issue", "resume", "43"));
	assert.match(repo.read(SPEC), /^blocked:$/m);
	assert.deepEqual(repo.issues()[43].labels, []);

	repo.env.FAKE_GH_FAIL = "1";
	const offline = repo.run("issue", "pause", "43", "otra cosa");
	accepted(offline);
	assert.match(offline.out, /Aviso: no se pudo actualizar el issue 43 \(sin conexión\)/);
	assert.match(repo.read(SPEC), /^blocked: otra cosa$/m);
	assert.equal(repo.run("issue", "pause", "43").code, 2);
});

test("la plantilla se puede leer, pero no aprobar sin llenarla", (t) => {
	const template = fs.readFileSync(new URL("../plugins/nexandra/templates/spec.md", import.meta.url), "utf8");
	const repo = setup(t, template);
	const status = JSON.parse(repo.state("status", "--json").out);
	assert.deepEqual([status[0].status, status[0].next], ["draft", "sdd-plan"]);
	refused(repo.state("check", "exportar-reporte"), /size debe ser[\s\S]*Hay preguntas abiertas[\s\S]*No hay reglas/);
	repo.write(DRAFT, MINOR);
	accepted(repo.state("check", "exportar-reporte"));
	assert.equal(repo.read(DRAFT), MINOR);
});
