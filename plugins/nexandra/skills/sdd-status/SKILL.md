---
name: sdd-status
description: Muestra en qué va cada spec y cada parche de nexandra, su siguiente paso, qué la detiene y qué skill usar para retomarla. Usar al retomar el trabajo o cuando la persona pregunte en qué va un cambio, qué sigue o qué está detenido.
---

# sdd-status

La raíz del plugin (`<raíz>`) es la carpeta dos niveles arriba de la que contiene este `SKILL.md`. Usar rutas absolutas a partir de ella y leer siempre los archivos en UTF-8.

1. Ejecutar desde el proyecto `node "<raíz>/scripts/state.mjs" status`, con el número de issue al final si la persona preguntó por una sola. Si no, ejecutar también `node "<raíz>/scripts/patch.mjs" status`: muestra los cambios sin spec, que se retoman con `sdd-patch`.
2. Mostrar el resultado en este orden: lo detenido, lo que está en curso y, en una línea, cuántas hay fusionadas.
3. Por cada spec no fusionada, decir en lenguaje simple en qué va, qué la detiene y qué skill la retoma. Si está en otra rama, decir cuál.
4. Si solo hay una en curso y nada la detiene, ofrecer retomarla.

Si el script se rechaza porque falta `nexandra.json`, decir que el proyecto se prepara con `sdd-init`.

Esta skill es de solo lectura: no cambia estados, archivos ni ramas, y no abre las specs salvo que la persona pida detalles.
