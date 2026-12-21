---
name: sdd-probe
description: Comprueba que el plugin nexandra encuentra sus scripts y puede usar sus agentes. Usar solo cuando la persona pida probar la instalación de nexandra.
---

# sdd-probe

La raíz del plugin es la carpeta dos niveles arriba de la que contiene este `SKILL.md`. Usar rutas absolutas a partir de ella; el directorio actual es el proyecto de la persona.

1. Ejecutar `node "<raíz>/scripts/probe.mjs"` y copiar su salida.
2. Lanzar el agente `agent-probe-echo`. Si la herramienta no tiene ese agente pero permite subagentes, lanzar uno genérico y pedirle que lea y siga `<raíz>/roles/agent-probe-echo.md`, dándole la ruta absoluta. No hacer su trabajo en esta conversación: si no se puede lanzar, decirlo.
3. Responder solo con:
   - `SCRIPT:` salida del paso 1
   - `AGENTE:` respuesta exacta del agente, o por qué no se pudo lanzar
   - `VÍA:` agente propio, subagente genérico o ninguno
   - `MODELO:` si la herramienta para lanzar agentes permite elegir el modelo, y con qué parámetro
