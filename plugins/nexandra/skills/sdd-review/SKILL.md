---
name: sdd-review
description: Revisa una spec construida con nexandra - valida que el código cumple cada regla, después busca problemas de seguridad, y dirige las correcciones hasta que quede bien o se agote el límite. Usar cuando termine la construcción de una spec o cuando la persona pida validar, revisar o auditar un cambio.
---

# sdd-review

La raíz del plugin (`<raíz>`) es la carpeta dos niveles arriba de la que contiene este `SKILL.md`. Usar rutas absolutas a partir de ella. Leer y escribir siempre los archivos en UTF-8, y ejecutar los comandos desde el proyecto.

El encabezado de la spec y las líneas `Validar` y `Seguridad` los escriben solo los scripts. Si uno se rechaza, resolver el motivo; no buscar otro camino. En Codex, si el sandbox impide escribir en `.git` o usar `gh`, pedir permiso y repetir el mismo comando.

**El detalle de los hallazgos no se publica.** La spec, los commits, el issue y los nombres de las pruebas llevan solo un resumen neutro. Cómo se explota, dónde y con qué datos va en `.nexandra/private/<issue>.md`.

## 1. Preparar

1. `node "<raíz>/scripts/state.mjs" status <n> --json`. Debe estar en `reviewing`, en la rama actual y sin `problems`. Si está en `executing`, sigue `sdd-execute`.
2. Comprobar que `git check-ignore .nexandra/private/x` responde. Si no, detenerse: el proyecto se prepara con `sdd-init`.
3. Si las pruebas completas no se ejecutaron en esta sesión desde el último cambio, ejecutar `commands.test`. Si fallan, son una falla de validación.
4. Obtener el commit base con `git merge-base HEAD <integración>` (con `origin/` si existe). Desde la segunda ronda, también el de la revisión anterior: el último commit `… · revisión, ronda …`. Si el plan se volvió a aprobar, la ronda empieza en 0 y se revisa el cambio completo, pero los `H-xx` corregidos se comprueban igual.

**Cómo lanzar un agente:** con la ruta de la spec, el commit base, la ronda, el commit de la revisión anterior, los `H-xx` marcados `corregido` y la ruta absoluta de `.nexandra/private/<issue>.md`, donde está su detalle. No darle opiniones ni resúmenes de lo construido. Si la herramienta no tiene ese agente pero permite subagentes, lanzar uno genérico y pedirle que lea y siga `<raíz>/roles/<agente>.md`, con la ruta absoluta. Usar el modelo que indique `models` en `nexandra.json` para la herramienta actual. Si no indica uno, en Claude usar `sonnet` para validar y `opus` para auditar, también con un agente genérico. Si no se pueden lanzar agentes, hacer la revisión siguiendo ese archivo y decir en el reporte que no fue independiente.

Cada agente se lanza nuevo en cada ronda, en los dos tamaños de spec.

## 2. Validar

1. Lanzar `agent-review-validator`.
2. Tratar su informe según §4.
3. Sin fallas: `node "<raíz>/scripts/state.mjs" result <n> validar aprobado` y seguir con §3. Con fallas: `result <n> validar falla` y §5, sin pasar a seguridad.

## 3. Seguridad

Solo con validar aprobado; nunca a la vez.

1. Lanzar `agent-review-auditor`.
2. Ejecutar `commands.audit`, si existe. Una vulnerabilidad de una dependencia que agrega o actualiza este cambio es un hallazgo; las que ya estaban se mencionan en el reporte final, sin detener.
3. Tratar el informe según §4.
4. Sin hallazgos: `result <n> seguridad aprobado` y §6. Con hallazgos: `result <n> seguridad falla` y §5.

## 4. Confirmar hallazgos

Comprobar cada uno leyendo el código o reproduciéndolo:

- **No se confirma:** descartarlo y anotar el motivo en el archivo privado, para no repetirlo.
- **Se confirma:** registrarlo en los dos lugares, con el siguiente ID libre:
  - en **Revisión** de la spec: `- **H-01 · alta · abierto** · Se reforzó la comprobación de los datos de entrada.` Es un resumen de la mejora, sin decir cómo se explota;
  - en `.nexandra/private/<issue>.md`: `## H-01`, con `archivo:línea`, el escenario, cómo se reproduce y la corrección sugerida.

**Si la spec no dice nada sobre el problema** (por ejemplo, no aclara quién puede acceder):

- Si la corrección no contradice nada aprobado ni cambia lo que obtiene quien usa bien el sistema, es un hallazgo normal: se corrige y se anota en **Desviaciones**, en términos neutros. No es una pausa, aunque el agente lo informe como de diseño.
- Si cambia un resultado visible o hay más de una respuesta razonable, es una pausa (§7).

Se registran todos, también los de severidad baja. Un `H-xx` marcado `corregido` que sigue ocurriendo vuelve a `abierto`.

## 5. Corregir

Primero, ver si toca detenerse (§7). Si no:

1. Agregar a **Tareas** una por hallazgo abierto, o una para varios con la misma causa: `- [ ] **T-05 · <nombre neutro>** (H-01)`.
2. `node "<raíz>/scripts/state.mjs" correct <n>`. Suma la ronda y se rechaza si se agotó el límite.
3. Commit solo de la spec: `FEATURE: #<n> · revisión, ronda <r>: a corregir`.
4. Continuar con `sdd-execute`, que corrige y devuelve la spec a `reviewing`. Entonces volver a §1: se valida otra vez y después seguridad.

No corregir aquí: quien revisa no arregla. No pedir confirmación entre rondas.

## 6. Terminar

1. `node "<raíz>/scripts/state.mjs" pass <n>`.
2. Commit solo de la spec: `FEATURE: #<n> · revisión, ronda <r>: aprobada`.
3. Decir en pocas líneas: rondas, hallazgos por severidad y estado, y lo que quedó sin revisar.
4. Continuar con la skill `sdd-close`. Si no está disponible, decir que quedó lista para cerrar.

## 7. Pausas

Detenerse solo si:

- se agotó el límite de rondas;
- un hallazgo reaparece después de corregirse;
- la corrección exige cambiar algo aprobado o un resultado visible que la spec no define (§4);
- conviene aceptar el riesgo en lugar de corregirlo.

Entonces agregar a la spec la sección **Preguntas**, después de Objetivo, con una `Q-xx` neutra (mínimo 2 opciones y una recomendación); ejecutar `node "<raíz>/scripts/issue.mjs" pause <n> "Hace falta una decisión sobre la revisión"`; hacer commit solo de la spec: `FEATURE: #<n> · en pausa`; y preguntar en el chat, donde sí se explica el detalle.

Con la respuesta, borrar la pregunta, ejecutar `issue.mjs resume <n>` y:

- **Cambiar el plan:** `sdd-plan` §6.
- **Aceptar el riesgo:** marcar el hallazgo `aceptado` y citar su decisión: `- **H-02 · baja · aceptado** · … (D-04)`. Agregar la `D-04` en Decisiones, en términos generales, y ejecutar `state.mjs accept-risk <n>`. Si no quedan hallazgos abiertos ni cambió el código, registrar como `aprobado` el paso que había fallado y continuar desde ahí. Solo la persona acepta riesgos.
- **Seguir corrigiendo:** §5. Si se agotó el límite, solo la persona puede subir `review.maxRounds`.

## Límites

- No modificar código ni pruebas.
- No aprobar con hallazgos abiertos ni bajar una severidad para avanzar.
- No hacer push ni abrir PR.
- No copiar el archivo privado a la spec, los commits, GitHub ni al chat, salvo al preguntar por una decisión.
