---
name: sdd-execute
description: Construye una spec aprobada de nexandra - crea su rama, reparte las tareas, comprueba las pruebas y hace un commit por tarea. Usar cuando un plan quede aprobado, cuando la persona pida construir o retomar una spec, o cuando la revisión devuelva correcciones.
---

# sdd-execute

La raíz del plugin (`<raíz>`) es la carpeta dos niveles arriba de la que contiene este `SKILL.md`. Usar rutas absolutas a partir de ella. Leer y escribir siempre los archivos en UTF-8, y ejecutar los comandos desde el proyecto.

El encabezado de la spec lo cambian solo los scripts. Si uno se rechaza, resolver el motivo; no buscar otro camino. En Codex, si el sandbox impide escribir en `.git` o usar `gh`, pedir permiso y repetir el mismo comando.

## 1. Preparar

1. Ejecutar `node "<raíz>/scripts/state.mjs" status <n> --json` y seguir según `status`:
   - `draft`: detenerse; falta aprobarla con `sdd-plan`.
   - `approved`: paso 2.
   - `executing`: retomar en §2 desde la primera tarea pendiente. Si la spec está en otra rama (`branch`), cambiar a ella; si hay cambios sin commit, ver primero de qué tarea son.
   - `reviewing` o `reviewed`: ya está construida; sigue la skill que indique `next`.
   - Si `problems` no está vacío, resolverlo antes (§4).
2. `node "<raíz>/scripts/state.mjs" start <n>`. Crea la rama `FEATURE/…` desde la de integración y cambia a ella. Se rechaza si hay cambios ajenos sin commit: son de la persona, así que preguntarle; no guardarlos, descartarlos ni incluirlos.
3. Hacer el primer commit solo con la spec: `FEATURE: #<n> · plan aprobado`.
4. Ejecutar `commands.test` de `nexandra.json`. Si ya falla antes de empezar, detenerse y decirlo: después no se sabría qué rompió este cambio.

## 2. Construir

Hacer las tareas pendientes **en orden y de una en una**.

**Quién construye:**

- **Completa:** el agente `agent-execute-builder`, **uno solo para toda la spec**. Lanzarlo con la ruta de la spec y la primera tarea; las siguientes se le envían como mensajes al mismo agente, para que no vuelva a leer todo. Si ya no existe, lanzar otro. Si la herramienta no tiene ese agente pero permite subagentes, lanzar uno genérico y pedirle que lea y siga `<raíz>/roles/agent-execute-builder.md`, con la ruta absoluta.
- **Menor**, o si no se pueden lanzar agentes: construye esta skill, siguiendo ese mismo archivo. El informe no hace falta.

**Modelo:** el que indique `models` en `nexandra.json` para la herramienta actual. Si no indica uno, en Claude usar `opus` cuando `sensitive` sea `true` o cuando `round` sea igual a `maxRounds`; en los demás casos, el del agente.

**Después de cada tarea:**

1. Comparar `git status` con los archivos informados y mirar el diff: que corresponda a la tarea, sin credenciales, archivos generados ni cambios ajenos, y sin pruebas debilitadas. Lo que no cuadre vuelve al constructor.
2. En la spec, marcar la tarea con `[x]`. Si corrige un `H-xx` y su prueba pasa, cambiar ese hallazgo de `abierto` a `corregido`; la revisión lo comprobará. Anotar en **Desviaciones** (sección que va después de Tareas; crearla si falta) los cambios técnicos informados, con su motivo. Comprobar que de verdad no alteran una regla, los datos ni un contrato; si los alteran, es una pausa (§4).
3. En una corrección, comprobar que el código, la prueba y el mensaje del commit no describen cómo se explota el problema.
4. Hacer un commit con los archivos de la tarea y la spec, agregados por su nombre: `FEATURE: #<n> · T-01 <nombre de la tarea>`.

No detenerse entre tareas ni pedir confirmación: el plan aprobado ya lo autoriza.

## 3. Entregar

1. Ejecutar `commands.test` completo. Si falla, vuelve al constructor; el arreglo va en otro commit de la tarea que lo causó.
2. `node "<raíz>/scripts/state.mjs" review <n>`. Comprueba tareas, pruebas por regla y commits.
3. Hacer commit de la spec: `FEATURE: #<n> · construcción terminada`, o `… · correcciones terminadas` si `round` es mayor que 0.
4. Decir en pocas líneas qué se construyó y las desviaciones, y continuar con la skill `sdd-review`, sin pedir confirmación. Si no está disponible, decir que quedó lista para revisar.

## 4. Pausas

Detenerse solo si:

- hay que cambiar una regla, los datos o un contrato aprobado;
- hay que ejecutar algo que borra o transforma datos existentes;
- hace falta una dependencia que el plan no menciona;
- la misma prueba falla después de 3 intentos distintos;
- falla algo del entorno que no se puede resolver aquí.

Entonces:

1. Agregar a la spec la sección **Preguntas**, después de Objetivo, con una `Q-xx`: qué pasó, mínimo 2 opciones y una recomendación.
2. `node "<raíz>/scripts/issue.mjs" pause <n> "<qué decisión hace falta>"`. Ese texto es público: sin detalles de seguridad ni credenciales; si el motivo es de seguridad, decir solo que hace falta una decisión.
3. Hacer commit solo de la spec: `FEATURE: #<n> · en pausa`. El código a medias se queda sin commit.
4. Hacer la pregunta en el chat y terminar el turno.

Con la respuesta:

- **Cambia algo aprobado:** borrar la pregunta, `issue.mjs resume <n>` y seguir con `sdd-plan` §6.
- **Solo aclara:** anotarla en **Desviaciones** con lo que decidió la persona, borrar la sección Preguntas, `issue.mjs resume <n>` y continuar.

## Límites

- No hacer push ni abrir PR.
- No agregar alcance ni editar lo aprobado.
- No usar `git add -A`, `git stash`, `git reset --hard` ni `git clean`: puede haber trabajo de la persona.
- No tener dos agentes escribiendo a la vez.
