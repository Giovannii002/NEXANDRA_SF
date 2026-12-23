import assert from "node:assert/strict";
import { test } from "node:test";
import { accepted, fixed, refused } from "./patch-helpers.mjs";

const DETAIL = ".nexandra/private/FIX-7-total.md";

test("la revisión sigue su orden, y las rondas tienen límite", (t) => {
	const repo = fixed(t, { config: { review: { maxRounds: 1 } } });
	refused(repo.patch("result", "seguridad", "aprobado"), /después de validar/);
	refused(repo.patch("result", "validar", "falla"), /al menos un hallazgo/);
	refused(repo.patch("correct"), /No hay hallazgos abiertos/);
	repo.write(DETAIL, "## H-01 · alta · abierto\n\nDetalle.\n");
	refused(repo.patch("result", "validar", "aprobado"), /hallazgos abiertos: H-01/);
	accepted(repo.patch("result", "validar", "falla"));
	accepted(repo.patch("correct"));
	refused(repo.patch("correct"), /1 rondas de corrección/);
	repo.write(DETAIL, "## H-01 alta corregido\n");
	refused(repo.patch("result", "validar", "aprobado"), /Hallazgo mal escrito/);
	repo.write(DETAIL, "## H-01 · alta · corregido\n\nDetalle.\n");
	accepted(repo.patch("result", "validar", "aprobado"));
	repo.write("total.js", "otra;\n");
	refused(repo.patch("result", "seguridad", "aprobado"), /sin commit/);
	repo.commit();
	refused(repo.patch("result", "seguridad", "aprobado"), /cambió después de validar/);
	repo.approve();
	assert.match(repo.patch("status").out, /ronda 1\n {2}Validar: aprobado · Seguridad: aprobado/);
	accepted(repo.publish());
	assert.match(repo.hub().prs[0].body, /Rondas de corrección: 1\n- Hallazgos alta · corregido: 1/);
});

test("publish no sube código sin revisar ni el detalle privado", (t) => {
	const repo = fixed(t);
	refused(repo.publish(), /Falta aprobar validar y seguridad/);
	const secret = "Con la sesión de otra persona se descargan todas las filas.";
	repo.write(DETAIL, `## H-01 · alta · corregido\n\n${secret}\n`);
	repo.approve();
	refused(repo.publish({ text: secret }), /detalle privado de H-01/);
	repo.write("total.js", "otra;\n");
	repo.commit();
	refused(repo.publish(), /cambió después de la revisión[\s\S]*total\.js/);
	assert.equal(repo.remoteHas("FIX/7-total"), false);
	repo.git("reset", "-q", "--hard", "HEAD~1");
	repo.advance("dev", "otro.js", "1;\n");
	refused(repo.publish(), /Falta traer lo nuevo/);
	repo.git("merge", "-q", "--no-edit", "origin/dev");
	accepted(repo.publish());
});
