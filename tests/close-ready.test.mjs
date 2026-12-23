import assert from "node:assert/strict";
import { after, test } from "node:test";
import { accepted, PRIVATE, prepare, refused, SPEC } from "./close-helpers.mjs";

const setup = prepare({ after }, {
	findings: "\n- **H-01 · alta · corregido** · Se reforzó el control de acceso.\n",
	detail: "# Hallazgos\n\n## H-01\n\n`reporte.js:12`. Con la sesión de otra persona se descargan todas las filas ajenas. Usar `ownerId`.\n",
});


test("exige traer integración, y acepta su código pero no otro", (t) => {
	const repo = setup(t);
	repo.advance("otro.js", "1;\n");
	refused(repo.close("check", "43"), /Falta traer lo nuevo de "origin\/dev"/);
	repo.git("merge", "-q", "--no-edit", "origin/dev");
	accepted(repo.close("check", "43"));
	repo.write("otro.js", "2;\n");
	refused(repo.close("check", "43"), /cambios sin commit/);
	repo.commit();
	refused(repo.close("check", "43"), /cambió después de la revisión[\s\S]*otro\.js/);
	accepted(repo.state("review", "43"));
	assert.match(repo.read(SPEC), /^status: reviewing$/m);
});

test("un conflicto resuelto en el código obliga a revisar otra vez", (t) => {
	const repo = setup(t);
	repo.advance("reporte.test.js", "// otra cosa\n");
	assert.throws(() => repo.git("merge", "-q", "--no-edit", "origin/dev"));
	repo.git("checkout", "--ours", "reporte.test.js");
	repo.commit("resuelto");
	refused(repo.close("check", "43"), /cambió después de la revisión[\s\S]*reporte\.test\.js/);
});

test("no publica el detalle privado, ni en commits anteriores", (t) => {
	const repo = setup(t);
	const leak = (name, content, message = "nota") => {
		repo.write(name, content);
		repo.commit(message);
	};
	leak("specs/current/nota.md", "Con la sesión de otra persona\nse descargan todas las filas ajenas.\n");
	refused(repo.close("check", "43"), /repiten el detalle privado de H-01/);
	repo.git("rm", "-q", "specs/current/nota.md");
	repo.commit("quitar");
	refused(repo.close("check", "43"), /repiten el detalle privado de H-01/);

	repo.git("reset", "-q", "--hard", "HEAD~2");
	accepted(repo.close("check", "43"));
	repo.git("commit", "-q", "--allow-empty", "-m", "corrige reporte.js:12");
	refused(repo.close("check", "43"), /repiten el detalle privado de H-01/);
	repo.git("reset", "-q", "--hard", "HEAD~1");
	repo.git("add", "-f", PRIVATE);
	repo.commit("todo");
	repo.git("rm", "-q", "--cached", PRIVATE);
	repo.commit("quitar");
	refused(repo.close("check", "43"), /Hay archivos de \.nexandra\/private\//);
});

test("un cambio no puede elegir su rama de destino", (t) => {
	const repo = setup(t);
	repo.git("push", "-q", "origin", "dev:main");
	repo.edit("nexandra.json", '"integration":"dev"', '"integration":"main"');
	repo.commit();
	refused(repo.close("check", "43"), /En "origin\/main", la rama de integración es "dev"/);
});
