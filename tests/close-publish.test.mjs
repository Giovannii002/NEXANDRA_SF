import assert from "node:assert/strict";
import { after, test } from "node:test";
import { accepted, BRANCH, prepare, refused } from "./close-helpers.mjs";

const setup = prepare({ after }, {
	findings: "\n- **H-01 · alta · corregido** · Se reforzó el control de acceso.\n",
	detail: "# Hallazgos\n\n## H-01\n\n`reporte.js:12`. Con la sesión de otra persona se descargan todas las filas ajenas. Usar `ownerId`.\n",
});


test("publish prueba, sube la rama y crea el PR sin detalles", (t) => {
	const repo = setup(t);
	accepted(repo.close("check", "43"));
	const { code, out } = repo.close("publish", "43");
	assert.equal(code, 0, out);
	assert.match(out, /PR creado: https:\/\/github\.com\/demo\/demo\/pull\/100/);
	const [pr] = repo.hub().prs;
	assert.equal(pr.title, "FEATURE: #43 · Exportar reporte");
	assert.equal(pr.baseRefName, "dev");
	assert.match(pr.body, /- Hallazgos alta · corregido: 1\n\nCloses #43/);
	assert.doesNotMatch(pr.body, /H-01|R-01|control de acceso/);
	assert.equal(repo.remoteHas(BRANCH), true);

	repo.setPr({ body: `Nota de la persona.\n\n${pr.body}` });
	accepted(repo.close("publish", "43"));
	assert.equal(repo.hub().prs.length, 1);
	assert.match(repo.hub().prs[0].body, /^Nota de la persona\.\n\n<!-- nexandra:inicio -->/);
	repo.setPr({ state: "CLOSED", headRefOid: "x" });
	refused(repo.close("publish", "43"), /se cerró sin fusionar/);
});

test("publish se detiene si las pruebas fallan, sin subir nada", (t) => {
	const repo = setup(t);
	repo.env.FALLA = "1";
	repo.git("switch", "-q", "dev");
	repo.advance("prueba.cjs", 'if (process.env.FALLA) { console.log("total incorrecto"); process.exit(1); }\n');
	repo.git("fetch", "-q");
	repo.git("merge", "-q", "--no-edit", "origin/dev");
	refused(repo.close("publish", "43"), /Las pruebas fallan[\s\S]*total incorrecto/);
	assert.equal(repo.remoteHas(BRANCH), false);
	assert.deepEqual(repo.hub().prs, []);
});

test("exige la memoria al día y una spec revisada", (t) => {
	const repo = setup(t);
	repo.git("rm", "-q", "specs/current/reportes.md");
	repo.commit();
	refused(repo.close("publish", "43"), /Falta actualizar specs\/current/);
	accepted(repo.state("reopen", "43"));
	refused(repo.close("publish", "43"), /se necesita reviewed/);
	assert.equal(repo.close("publish").code, 2);
	assert.equal(repo.close("otro", "43").code, 2);
});
