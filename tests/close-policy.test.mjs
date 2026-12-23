import assert from "node:assert/strict";
import { after, test } from "node:test";
import { accepted, PRIVATE, prepare, refused } from "./close-helpers.mjs";
import { FULL } from "./helpers.mjs";

const RISKY = FULL.replace("sensitive: false", "sensitive: true")
	.replace("## Decisiones", "## Datos\n\n**Se borran los reportes viejos.**\n\n## Decisiones");
const setup = prepare({ after }, {
	config: { merge: { auto: false }, branches: { integration: "dev", production: "dev" } },
	spec: RISKY,
	findings: "\n- **H-01 · baja · aceptado** · Riesgo conocido (D-01).\n- **H-02 · alta · corregido** · Se reforzó el control.\n",
	detail: "# Hallazgos\n\n## H-01\n\nDetalle uno.\n\n## H-02\n\nDetalle dos.\n",
});

test("la política del proyecto y el tipo de cambio detienen la fusión automática", (t) => {
	const repo = setup(t);
	accepted(repo.close("publish", "43"));
	const { out } = repo.close("merge", "43");
	for (const reason of [/no tiene habilitada/, /es la de producción/, /es sensible/, /borra o transforma datos/, /Se aceptaron riesgos/]) assert.match(out, reason);
	assert.equal(repo.hub().prs[0].state, "OPEN");
});

test("un cambio no puede habilitar su propia fusión", (t) => {
	const repo = setup(t);
	repo.edit("nexandra.json", '"auto":false', '"auto":true');
	repo.commit();
	accepted(repo.state("review", "43"));
	for (const step of ["validar", "seguridad"]) accepted(repo.state("result", "43", step, "aprobado"));
	accepted(repo.state("pass", "43"));
	repo.commit();
	accepted(repo.close("publish", "43"));
	refused(repo.close("merge", "43"), /no tiene habilitada la fusión automática/);
});

test("clean solo conserva el detalle de los riesgos aceptados", (t) => {
	const repo = setup(t);
	accepted(repo.close("publish", "43"));
	repo.git("push", "-q", "origin", "HEAD:dev");
	repo.setPr({ state: "MERGED", headRefOid: repo.git("rev-parse", "HEAD") });
	accepted(repo.close("clean", "43"));
	assert.equal(repo.read(PRIVATE), "# Riesgos aceptados\n\n## H-01\n\nDetalle uno.\n");
});
