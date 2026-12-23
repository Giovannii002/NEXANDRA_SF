# Diseño de `nexandra`

Plugin de Spec-Driven Development para Claude y Codex, instalable en cualquier proyecto.

Estado: diseño acordado. Lo comprobado con un plugin mínimo está en §16.

## 1. Principios

1. **La persona aprueba una vez.** Después solo se le busca si aparece algo que el plan no autorizó.
2. **El proceso se ajusta al tamaño del cambio.**
3. **Quien escribe no se revisa**, siempre que la herramienta tenga agentes.
4. **Cada regla tiene un ID y una prueba que la demuestra.**
5. **Los scripts controlan, el modelo piensa.** Estados, límites y condiciones de fusión los comprueba un script.
6. **Siempre se puede leer cómo funciona el sistema hoy**, sin reconstruirlo desde el historial.
7. **El plugin no conoce la tecnología del proyecto.** Comandos, ramas y reglas técnicas los declara cada proyecto.

## 2. Vista general

```text
PLANEAR → [persona aprueba] → EJECUTAR → REVISAR → CERRAR → fusionado
                                  ▲          │
                                  └ corregir ┘  (máximo 3 rondas)
```

Desde la aprobación, cada componente inicia el siguiente. Las skills también se pueden invocar por separado para retomar un trabajo cortado.

| Componente | Skill | Agentes |
| --- | --- | --- |
| 1. Planear | `sdd-plan` | `agent-plan-critic` |
| 2. Ejecutar | `sdd-execute` | `agent-execute-builder` |
| 3. Revisar | `sdd-review` | `agent-review-validator`, `agent-review-auditor` |
| 4. Cerrar | `sdd-close` | Ninguno |

Tres skills de apoyo:

- **`sdd-init`:** prepara un proyecto (§14).
- **`sdd-status`:** muestra cada spec, su siguiente paso, qué la detiene y qué skill usar para retomarla. Muestra también los parches en curso. Solo ejecuta los scripts.
- **`sdd-patch`:** lleva de principio a fin los cambios sin spec (§11).

Ninguna skill se ejecuta en un proyecto sin `nexandra.json`, salvo `sdd-init`.

### Skills y agentes

- **Skill** (`sdd-<acción>`): dirige y habla con la persona.
- **Agente** (`agent-<componente>-<rol>`): se usa cuando conviene una mirada independiente o aislar mucho trabajo. Lo lanza una skill, no la persona. No aprueba, no acepta riesgos y no cambia reglas.
- **Claude y Codex:** las instrucciones y los scripts son compartidos. En Claude, cada agente es un archivo mínimo que apunta a esas instrucciones; en Codex, la skill se las da a un subagente (§14). Si no hay agentes disponibles, la skill hace ese trabajo.

## 3. La spec

Un archivo por cambio: `specs/<issue>-<nombre>.md`, por ejemplo `specs/43-exportar-reporte.md`. Mientras es borrador va sin número; lo toma del issue al aprobarse, así dos specs en paralelo no chocan.

### 3.1. Tamaños

Es **ajuste menor** solo si cumple todo; si falla algo, o hay duda, es **completa**:

- no cambia la estructura de los datos ni modifica datos existentes;
- no toca permisos, autenticación, datos personales ni dinero;
- no agrega ni rompe un contrato que otros consumen;
- cabe en unas 5 reglas.

El agente propone el tamaño con su motivo y la persona lo confirma al aprobar. Si al ejecutar deja de cumplir algo, vuelve a Planear y se agregan las secciones que falten.

Aparte del tamaño, un cambio es **sensible** si toca permisos, autenticación, datos personales o dinero. Nunca se fusiona solo y lo construye un modelo de nivel alto.

Lo que no cambia el comportamiento esperado no lleva spec (§11).

### 3.2. Secciones

| Sección | Menor | Completa | Contenido |
| --- | --- | --- | --- |
| Objetivo | Sí | Sí | Qué cambia, para quién y por qué |
| Preguntas | Temporal | Temporal | `Q-xx` sin resolver |
| Alcance | Sí | Sí | Qué incluye y qué queda fuera |
| Flujo | No | Sí | Pasos, actores y caminos alternos |
| Reglas | Sí | Sí | `R-xx`: comportamiento, validaciones y errores |
| Riesgos | No | Sí | Seguridad, concurrencia, datos existentes |
| Datos | No | Si aplica | Qué se guarda, relaciones y migraciones |
| Contratos | No | Si aplica | API, eventos, comandos o integraciones |
| Interfaz | No | Si aplica | Pantallas, estados y textos |
| Decisiones | Si hay | Si hay | `D-xx`: qué se eligió y por qué, y riesgos aceptados |
| Tareas | Sí | Sí | `T-xx`: qué se hace, en qué orden y qué reglas cumple |
| Desviaciones | Si hay | Si hay | Cambios técnicos que no alteran lo aprobado |
| Revisión | Sí | Sí | Resultado, rondas y hallazgos `H-xx`, sin detalle explotable (§12) |

### 3.3. IDs

`Q` pregunta, `R` regla, `D` decisión, `T` tarea, `H` hallazgo. Son locales a la spec; desde fuera se citan con su número: `43/R-02`. Un ID no se reutiliza.

### 3.4. Preguntas

```markdown
- **Q-01 · ¿Quién puede exportar el reporte?**
  - A) Solo administradores
  - B) Cualquier usuario con acceso al módulo
  - Recomiendo: A, porque incluye datos de clientes.
  - Respuesta:
```

- Mínimo 2 opciones reales y una recomendación con su motivo. La persona puede responder algo distinto.
- Solo se pregunta lo que no se resuelve leyendo el código o las reglas del proyecto.
- Se muestran también en el chat. Si la persona responde ahí, el agente lo registra en el archivo.
- La respuesta pasa a una regla, al alcance o a una decisión, y la pregunta se borra.
- Un plan con preguntas abiertas no se puede aprobar.
- Si surge una al ejecutar o revisar, el flujo se detiene, la anota aquí y avisa en el issue. Si la respuesta cambia algo aprobado, vuelve a Planear; si solo aclara, continúa.

### 3.5. Formato

El script de estados lee estas líneas; las que no siguen el formato se rechazan en lugar de ignorarse. Los títulos de sección (`## Reglas`) siempre van en español, sin importar `language`.

```markdown
- **R-01 · Formato.** El reporte sale en CSV.
- **D-01 · CSV.** Es lo que usa el cliente.
- [ ] **T-01 · Exportar** (R-01)
- [ ] **T-03 · Corregir el acceso** (H-01)
- **H-01 · alta · abierto** · Resumen neutro.
```

- Un hallazgo es `crítica`, `alta`, `media` o `baja`, y está `abierto`, `corregido` o `aceptado`. Si se acepta, cita su `D-xx`.
- Lo que se retira se tacha: `- ~~**R-03 · Vieja.**~~ Motivo.`
- Las líneas `Validar` y `Seguridad` de Revisión las escribe el script, con el commit revisado.

## 4. Planear

**Objetivo:** un plan que se aprueba una sola vez y que otro agente puede ejecutar sin adivinar.

**Entrada:** una idea en el chat o un issue existente.

1. **Entender:** leer el issue, el código afectado, las reglas del proyecto y la memoria (§8).
2. **Preguntar:** todas las dudas juntas.
3. **Escribir** la spec.
4. **Comprobar:** `agent-plan-critic`, en solo lectura, busca contradicciones, huecos, riesgos y reglas que no se pueden comprobar. Una sola pasada. Lo claro lo corrige la skill; lo que dependa de la persona se vuelve una pregunta. En un ajuste menor, la skill repasa la misma lista sin agente.
5. **Aprobar:** la persona aprueba el plan completo. Se crea el issue, si no existía, y la spec toma su número.

**Salida:** spec aprobada e issue con las tareas como casillas.

**Límite:** no escribe código.

**La aprobación autoriza** ejecutar, revisar, corregir, publicar y, si se cumple §7.1, fusionar en la rama de integración.

## 5. Ejecutar

**Objetivo:** convertir la spec en código con pruebas, sin rediseñar el plan.

**Entrada:** una spec aprobada, o tareas de corrección de Revisar.

1. **Preparar:** comprobar que la spec está aprobada y sin preguntas, crear la rama `FEATURE/<issue>-<nombre>` desde la de integración, en la carpeta actual, y guardar la spec como primer commit.
2. **Construir:** `agent-execute-builder` hace las tareas en orden, según las reglas técnicas del proyecto. Es uno por spec, no uno por tarea. En un ajuste menor construye la skill.
3. **Probar:** al menos una prueba por regla, nombrada con su ID (`"43/R-02 · …"`). En una corrección, primero la prueba que falla.
4. **Comprobar:** la suite completa en verde.
5. **Entregar:** tareas marcadas, desviaciones anotadas y un commit por tarea, que hace la skill. Sin push.

**Se detiene si:**

- hay que cambiar una regla, los datos o un contrato aprobado;
- va a borrar o transformar datos existentes;
- necesita una dependencia que el plan no menciona;
- la misma prueba falla después de 3 intentos distintos.

## 6. Revisar

**Objetivo:** demostrar que el código cumple la spec y que no se puede atacar ni romper fácilmente.

**Entrada:** ejecución terminada, con pruebas en verde y todo en commits.

```text
VALIDAR ──ok──► SEGURIDAD ──ok──► Cerrar
   │ falla          │ hallazgo
   └────► CORREGIR ◄┘
             └──► vuelve a VALIDAR
```

1. **Validar:** `agent-review-validator` comprueba que cada regla se cumple y que su prueba fallaría si se incumpliera.
2. **Seguridad:** `agent-review-auditor` busca cómo atacar o romper el cambio: permisos, entradas, datos expuestos, concurrencia, abuso y dependencias.
3. **Confirmar:** la skill comprueba cada hallazgo en el código. Lo que no se confirma se descarta. El detalle se guarda aparte (§12).
4. **Corregir:** cada `H-xx` confirmado genera una tarea para `sdd-execute`, con la prueba que lo reproduce si es comprobable. Se corrigen todos, también los de severidad baja, en una misma ronda.
5. **Repetir:** se valida de nuevo y después seguridad, solo sobre lo que cambió y lo que eso afecta.

Los dos agentes se usan en ambos tamaños y no modifican código. Corrige quien construye, nunca quien encontró el problema.

**Límite:** 3 rondas de corrección en total, entre validar y seguridad. Configurable por proyecto. La última ronda permitida usa un modelo de nivel alto.

**Se detiene si:**

- se agota el límite;
- un hallazgo reaparece después de corregirse;
- la corrección exige cambiar algo aprobado;
- conviene aceptar el riesgo. Solo la persona puede aceptarlo, y queda como `D-xx`.

## 7. Cerrar

**Objetivo:** integrar el cambio, dejar la memoria al día y no dejar nada suelto.

**Entrada:** Revisar aprobado.

1. **Consolidar:** actualizar la memoria del proyecto (§8) en la misma rama.
2. **Actualizar:** traer lo nuevo de la rama de integración y repetir las pruebas.
3. **Publicar:** comprobar que ningún detalle privado esté en los commits (§12), subir la rama, abrir el PR ligado al issue y marcar las tareas terminadas.
4. **Fusionar:** si se cumple §7.1, con merge normal. Si no, el PR queda listo, el issue recibe `needs-human` y se dice qué falta.
5. **Limpiar:** confirmar la fusión, cerrar el issue y borrar la rama local y la remota.
6. **Reportar:** qué se construyó, rondas, hallazgos, lecciones agregadas y pendientes.

### 7.1. Fusión automática

Un script comprueba que se cumpla todo:

- el proyecto la habilitó (viene desactivada);
- el destino es la rama de integración, **nunca producción**;
- no hubo conflictos;
- las pruebas y las comprobaciones del PR están en verde;
- después de la revisión no cambió el código, salvo por la actualización del paso 2;
- no hay comentarios sin resolver en el PR;
- el cambio no es sensible (§3.1);
- no borra ni transforma datos existentes;
- no se aceptaron riesgos durante la revisión.

Cómo se comprueba (`lib/release.mjs`, común a `close.mjs` y `patch.mjs`):

- **Código revisado:** git calcula la fusión limpia de `reviewed_commit` con integración; si el código de la rama no es idéntico, se vuelve a revisar. Así un conflicto resuelto a mano nunca se fusiona sin revisión.
- **Pruebas:** las ejecuta él mismo y solo fusiona el commit exacto que las pasó.
- **Configuración:** `nexandra.json` se lee de integración.
- **Datos:** cuenta como borrado o transformación cualquier texto en negritas en la sección Datos.
- **Comentarios:** detiene la fusión cualquier hilo sin resolver, revisión con cambios pedidos o comentario visible de una persona. Los de bots no cuentan, salvo sus hilos.
- **Comprobaciones:** espera 2 minutos desde la última actualización del PR, porque tardan en aparecer.
- **Detalle privado:** busca copias en todos los commits, no paráfrasis.

Las protecciones de rama y los permisos del proyecto siempre mandan: si bloquean la fusión, el PR queda para la persona.

## 8. Memoria del proyecto

- **`specs/current/<dominio>.md`:** cómo funciona el sistema hoy.
- **`specs/<issue>-<nombre>.md`:** qué se decidió en cada cambio y por qué. Es historial.
- **`specs/lessons.md`:** una línea por error confirmado que podría repetirse y cómo evitarlo. Se agregan solas y aparecen en el reporte final. Las reglas técnicas del proyecto no se cambian sin la persona.

## 9. Issues de GitHub

Un issue por spec, y uno por FIX o HOTFIX. Las tareas son casillas en su descripción, no issues aparte.

| Momento | Qué se actualiza |
| --- | --- |
| Plan aprobado | Se crea, si no existía, con objetivo, alcance y casillas |
| El flujo se detiene | Etiqueta `needs-human` y un comentario con la pregunta |
| Se abre el PR | Casillas terminadas; el PR lo enlaza |
| Fusionado | Se cierra |

Si se parte de un issue existente, se conservan su título y su texto; el resumen de la spec se agrega al final y se actualiza ahí.

Ni el issue ni el PR describen vulnerabilidades: solo cuántas hubo y su estado. Si una pausa es por seguridad, el issue solo dice que hace falta una decisión. Tampoco llevan credenciales ni copias de la spec.

## 10. Estados

```text
draft → approved → executing → reviewing → reviewed → (fusionado)
  ▲                    ▲            │
  │                    └ corregir ──┘
  └── cambia algo aprobado: desde cualquier estado
```

El script de estados es el único que los cambia y rechaza las transiciones inválidas:

| Pasa a | Exige |
| --- | --- |
| `approved` | Sin preguntas abiertas, secciones completas para su tamaño, cada regla con una tarea y un issue asignado |
| `executing` | Plan aprobado sin cambios y rama correcta |
| `reviewing` | Tareas terminadas, una prueba por regla y todo en commits |
| `executing` (corregir) | Hallazgos con su tarea y rondas disponibles; suma una ronda |
| `reviewed` | Validar y seguridad aprobados, sin hallazgos abiertos |
| `reviewing` (desde `reviewed`) | El código cambió después de la revisión |

"Fusionado" no se guarda: se consulta en el PR.

El estado vive en el encabezado de la spec, así viaja con la rama:

```yaml
---
status: executing
size: full
sensitive: false
issue: 43
round: 1
blocked:
approved_hash: 3f9a…
reviewed_commit:
---
```

- **`blocked`:** motivo de la pausa. No es un estado, así se sabe a dónde volver.
- **`approved_hash`:** huella de lo aprobado. Si el plan cambia sin volver a aprobarse, el flujo se detiene. No incluye tareas, desviaciones ni revisión. Un riesgo que la persona acepta después se registra y actualiza la huella.
- **`reviewed_commit`:** último commit revisado. Al cerrar se compara contra él para detectar código que cambió después.

El script no puede saber si la persona aprobó de verdad: la skill solo registra la aprobación después de una respuesta explícita.

## 11. Cambios sin spec

`sdd-patch` los lleva de principio a fin, con las mismas pruebas, revisión y PR.

| Tipo | Rama | Commit y PR | Cuándo |
| --- | --- | --- | --- |
| FEATURE (con spec) | `FEATURE/43-exportar-reporte` | `FEATURE: #43 · …` | Cambia el comportamiento |
| FIX | `FIX/51-total-incorrecto` | `FIX: #51 · …` | El código incumple lo esperado |
| HOTFIX | `HOTFIX/52-login-caido` | `HOTFIX: #52 · …` | Error urgente en producción |
| REFACTOR | `REFACTOR/<nombre>` | `REFACTOR: …` | Cambia el código, no el comportamiento |
| CHORE | `CHORE/<nombre>` | `CHORE: …` | Documentación, configuración, dependencias |

Solo FEATURE, FIX y HOTFIX llevan issue.

1. **Clasificar:** si cambia el comportamiento esperado, los datos o un contrato, pasa a `sdd-plan`.
2. **Cambiar:** crear la rama, hacer el cambio y probarlo.
3. **Revisar:** según el tipo, con el mismo límite de rondas.
4. **Cerrar:** mismo PR, condiciones de fusión y limpieza que en §7.

| Tipo | Cómo se comprueba |
| --- | --- |
| FIX y HOTFIX | Prueba que reproduce el error, validar y seguridad |
| REFACTOR | Pruebas actuales sin modificar, validar y seguridad |
| CHORE | Suite completa; con dependencias, también su auditoría |

- **Error sin regla escrita:** si lo esperado es evidente, se corrige y la regla se agrega a `specs/current/`. Si es discutible, se pregunta.
- **HOTFIX:** sale de producción y su PR a producción siempre lo fusiona la persona. Después se abre otro PR para llevarlo a integración.
- **Sesión cortada:** se retoma desde la rama. El avance de la revisión vive en `.nexandra/private/`; si falta, por ejemplo en otra computadora, se repite.

Cómo lo comprueba `patch.mjs`, además de lo de §7.1:

- **FIX y HOTFIX:** existe una prueba con el nombre `#51 · …`.
- **REFACTOR:** no se modificó ni borró ningún archivo de pruebas existente. Los reconoce por los nombres habituales.
- **CHORE:** como nadie más lo revisa, solo se fusiona sin la persona si únicamente cambia documentación que no esté en `rules`.
- **Sensible:** lo declara la skill al publicar.
- **HOTFIX a integración:** va en la rama `HOTFIX/…-integracion` y conserva la revisión si la fusión es limpia; con conflictos, se revisa otra vez. El issue se cierra al final.

## 12. Seguridad de lo que se publica

La spec se sube con la rama, y lo que entra al historial de git no se borra. En todos los repositorios, públicos o privados:

| Se publica en la spec | Se queda en la computadora |
| --- | --- |
| ID, severidad y estado del hallazgo | Cómo se explota y con qué datos |
| Resumen neutro de la corrección | Archivo y línea del problema |
| Riesgo aceptado, en términos generales | Por qué es explotable |

- El detalle vive en `.nexandra/private/`, ignorado por git. Un script comprueba antes de subir la rama que nada de ahí esté en los commits.
- La prueba que reproduce el problema se publica junto con su corrección, con un nombre neutro.
- Al fusionar se borra el detalle, salvo el de los riesgos aceptados.
- Si se cambia de computadora a media revisión, el detalle no viaja y hay que repetirla.
- **Vulnerabilidad que ya está en producción:** el flujo se detiene antes de subir nada y la persona decide cómo publicar la corrección.

## 13. Configuración del proyecto

`nexandra.json`, en la raíz. Solo contiene lo que cambia entre proyectos; el proceso no se configura.

```json
{
  "version": 1,
  "language": "es",
  "branches": { "integration": "dev", "production": "main" },
  "commands": { "test": "pnpm test", "audit": "pnpm audit --prod" },
  "rules": {
    "always": ["AGENTS.md"],
    "security": ["docs/rules/security.md"],
    "data": ["docs/rules/database.md"]
  },
  "review": { "maxRounds": 3 },
  "merge": { "auto": false },
  "models": { "claude": { "agent-execute-builder": "opus" } }
}
```

| Campo | Para qué | Si falta |
| --- | --- | --- |
| `version` | Formato del archivo | Obligatorio |
| `language` | Idioma de specs, issues y PR | `es` |
| `branches.integration` | De dónde sale y a dónde vuelve cada rama | Obligatorio |
| `branches.production` | Rama que el flujo nunca fusiona | No hay fusión automática |
| `commands.test` | Suite completa | Obligatorio |
| `commands.audit` | Revisar dependencias | Se omite y se reporta |
| `rules` | Qué reglas técnicas leer: siempre, o según lo que toque el cambio | Ninguna |
| `review.maxRounds` | Límite de correcciones | `3` |
| `merge.auto` | Habilitar la fusión automática | `false` |
| `models` | Cambiar el modelo de un agente | Los de §15 |

- Ningún agente cambia este archivo, salvo que la persona lo pida.
- `merge.auto` se lee de la rama de integración, no de la del cambio: un cambio no puede habilitar su propia fusión.
- Si integración y producción son la misma rama, la fusión siempre es manual.
- No lleva credenciales.

## 14. Instalación

```text
NEXANDRA_SF/
├── .claude-plugin/marketplace.json     # catálogo para Claude
├── .agents/plugins/marketplace.json    # catálogo para Codex
└── plugins/nexandra/
    ├── .claude-plugin/plugin.json
    ├── .codex-plugin/plugin.json
    ├── skills/                         # compartidas
    ├── roles/                          # instrucciones de cada agente, compartidas
    ├── agents/                         # solo Claude: apuntan a roles/
    └── scripts/                        # compartidos, en Node sin dependencias
```

**Plugin**, una vez por computadora:

```sh
# Claude
claude plugin marketplace add Giovannii002/NEXANDRA_SF
claude plugin install nexandra@nexandra

# Codex
codex plugin marketplace add Giovannii002/NEXANDRA_SF
codex plugin add nexandra@nexandra
```

En Claude se instala para el usuario; con un equipo, se declara en cada proyecto. Las versiones son explícitas (`0.1.0`): solo cambia al publicar una nueva.

**Proyecto**, una vez por repositorio, con `sdd-init`:

1. Comprobar Node, git, `gh` y su sesión.
2. Detectar ramas, comandos y reglas, proponer `nexandra.json` y esperar confirmación.
3. Crear `specs/`, agregar `.nexandra/private/` a `.gitignore` y crear la etiqueta `needs-human`.
4. Avisar si ya hay ramas como `feature/`: en Windows y Mac, git puede confundirlas con `FEATURE/`.
5. Ofrecer un hook que bloquea el push directo a integración y producción. Si ya hay hooks, no los reemplaza y lo dice.

Si el proyecto ya está preparado, solo agrega lo que falte, sin sobrescribir.

## 15. Modelos

| Agente | Nivel | En Claude |
| --- | --- | --- |
| `agent-plan-critic` | Alto | `opus` |
| `agent-execute-builder` | Estándar | `sonnet` |
| `agent-review-validator` | Estándar | `sonnet` |
| `agent-review-auditor` | Alto | `opus` |

- El constructor sube a nivel alto en los cambios sensibles y en la última ronda de corrección.
- Se usan alias, no versiones exactas.
- Las skills usan el modelo de la sesión. Para `sdd-plan` conviene uno de nivel alto.
- En Codex, los subagentes usan el modelo de la sesión, salvo que se indique otro.

## 16. Comprobado con el plugin mínimo

Probado el 2026-12-21 en Windows, instalando desde una carpeta local, con Claude Code 2.1.353 y Codex 0.178.0:

1. **Rutas:** la misma skill encuentra `scripts/` y `roles/` en las dos herramientas si calcula la raíz del plugin desde la ubicación de su `SKILL.md`.
2. **Agentes en Codex:** una skill puede lanzar un subagente genérico que sigue las instrucciones de `roles/`.
3. **Modelo en Codex:** se elige con el parámetro `model` al lanzar el subagente.

**Cuidado con los acentos:** en Windows, Codex leyó la skill con PowerShell y los acentos llegaron dañados. Las skills deben pedir leer y escribir siempre en UTF-8, y el script de estados debe rechazar una spec con texto dañado.

**Sandbox de Codex en Windows:** no permite las tuberías con las que Node captura la salida de otros programas. Los scripts usan archivos temporales en ese caso, lo que requiere el modo `workspace-write`. Escribir en `.git` (hooks, ramas, commits) y usar `gh` necesita permiso de la persona.

**Ramas en mayúsculas:** si existe una rama `feature/…`, git en Windows guarda `FEATURE/43-x` como `feature/43-x`. Se evita con `git pack-refs --all` antes de crear la rama; lo hace `sdd-execute`.

Falta probar la instalación desde GitHub.
