---
name: sdd-init
description: Prepara un proyecto para usar el flujo de nexandra - comprueba las herramientas, detecta ramas, comandos y reglas, propone nexandra.json y crea lo que falte. Usar cuando la persona pida instalar, preparar o configurar nexandra en un proyecto, o cuando otra skill avise que falta nexandra.json.
---

# sdd-init

La raíz del plugin (`<raíz>`) es la carpeta dos niveles arriba de la que contiene este `SKILL.md`. Usar rutas absolutas a partir de ella. Leer y escribir siempre los archivos en UTF-8.

Se puede repetir sin riesgo: solo agrega lo que falte.

## 1. Revisar

1. Ejecutar `node --version`. Si falla o es menor que 20, detenerse y decir que el plugin necesita Node 20 o posterior, aunque el proyecto use otro lenguaje.
2. Ejecutar desde el proyecto `node "<raíz>/scripts/init.mjs" detect`. Devuelve datos de git, GitHub, ramas, hooks y configuración. No cambia nada.
3. Buscar en el proyecto, sin ejecutar nada:
   - el comando de la **suite completa** de pruebas y el de la auditoría de dependencias (manifiestos, README, CI);
   - los archivos de **reglas técnicas** (`AGENTS.md`, `CLAUDE.md`, guías de contribución, carpetas de reglas) y a qué área aplica cada uno.

Si no hay repositorio git, detenerse: la persona decide si crearlo.

## 2. Proponer

Si `nexandra.json` ya existe, no reescribirlo: señalar solo lo que le falte o no sea válido.

Si no existe, mostrar el contenido propuesto:

```json
{
  "version": 1,
  "language": "es",
  "branches": { "integration": "dev", "production": "main" },
  "commands": { "test": "…", "audit": "…" },
  "rules": { "always": ["AGENTS.md"], "security": ["…"] },
  "review": { "maxRounds": 3 },
  "merge": { "auto": false }
}
```

- Omitir lo que no aplique, en lugar de inventarlo. `commands.audit`, `rules` y `branches.production` son opcionales.
- En `rules`, `always` se lee en todo cambio; las demás claves son áreas (`security`, `data`, `api`, `ui`…) y se leen si el cambio las toca.
- `merge.auto` se propone siempre en `false`. Explicar en una frase qué hace, para que la persona decida.
- Si no hay suite de pruebas, decirlo: el flujo la necesita y no se puede preparar el proyecto sin ella.

Lo que no se pueda resolver leyendo el proyecto se pregunta, todo junto, con mínimo 2 opciones y una recomendación con su motivo.

Junto con la propuesta, pedir las decisiones que afectan fuera del archivo:

- **Etiqueta:** crear `needs-human` en GitHub, si `github.repo` tiene valor.
- **Hook:** bloquear en esta copia del repositorio el push directo a integración y producción. La primera subida de esas ramas a un remoto nuevo sí se permite. Si `hooks.foreign` es `true`, no ofrecerlo: explicar que ya hay hooks y que habría que agregarlo ahí a mano.

Esperar la confirmación. No escribir nada antes.

## 3. Aplicar

1. Escribir `nexandra.json` con lo confirmado.
2. Ejecutar `node "<raíz>/scripts/init.mjs" apply`, con `--label` y `--hook` solo si la persona los aceptó. Valida la configuración antes de crear nada.
3. En Codex, `.git` suele estar protegido y `gh` sin red: si `--hook` o `--label` fallan por eso, pedir permiso y repetir el mismo comando.
4. Si se rechaza por otro motivo, corregirlo y repetir. Si la corrección cambia algo confirmado, preguntar.

## 4. Informar

- Qué se creó, qué ya existía y qué quedó pendiente, tal como lo dice el script.
- **GitHub:** en Codex, el sandbox puede impedir que `gh` use la red o su sesión; si falla ahí, repetir el comando con permiso antes de decir que falta. Si `github` indica que falta `gh`, la sesión o el repositorio, decir cómo resolverlo. Sin eso no se pueden aprobar specs, porque su número sale del issue.
- **Ramas:** si `branches.conflicting` tiene elementos, avisar que en Windows y Mac git puede confundir `feature/` con `FEATURE/`. El flujo lo evita al crear sus ramas, pero conviene no seguir creando ramas con esos prefijos en minúsculas.
- Los archivos nuevos quedan **sin commit**. Recordar que `nexandra.json` debe llegar a la rama de integración antes de empezar la primera spec, y también a producción, con su PR, para poder hacer un `HOTFIX`: esa rama sale de producción. El hook es de cada copia del repositorio.

## Límites

- No hacer commit, push ni cambios de rama.
- No ejecutar las pruebas ni otros comandos del proyecto.
- No sugerir `--no-verify` ni otra forma de saltarse el hook.
- No reemplazar hooks ni configuración existentes.
