---
status: draft
size:
sensitive:
---
# <Nombre del cambio>

<!-- Cada sección dice para qué sirve y qué escribir. Estos comentarios se borran al llenarla.
Encabezado: `size` es minor o full, y decide qué secciones lleva la spec. `sensitive` es true si toca permisos, autenticación, datos personales o dinero: nunca se fusiona sola. `status` lo cambia solo el script.
-->

## Objetivo

<!-- Para qué: saber qué se busca y poder decidir si algo sobra o falta.
Qué escribir: qué cambia, para quién y por qué. 1 a 3 frases.
-->

## Preguntas

<!-- Para qué: resolver las dudas antes de construir. Mientras exista esta sección, el plan no se puede aprobar.
Qué escribir: solo lo que no se resuelve leyendo el proyecto. Al responderse, cada una pasa a una regla, al alcance o a una decisión; después se borra la sección completa.
- **Q-01 · ¿Pregunta concreta?**
  - A) Opción
  - B) Opción
  - Recomiendo: A, porque…
  - Respuesta:
-->

## Alcance

<!-- Para qué: poner el límite del cambio y evitar que crezca al construirlo.
Qué escribir: qué incluye y qué queda fuera.
-->

## Flujo

<!-- Solo completa.
Para qué: ver el recorrido de principio a fin y descubrir casos que faltan.
Qué escribir: pasos numerados, actores y caminos alternos.
-->

## Reglas

<!-- Para qué: definir cuándo el cambio está bien hecho. Cada regla tendrá su prueba y se valida en la revisión.
Qué escribir: comportamiento, validaciones y errores. Una regla, un comportamiento que una prueba pueda comprobar.
- **R-01 · Nombre corto.** Qué debe pasar y, si se incumple, qué error se da.
-->

## Riesgos

<!-- Solo completa.
Para qué: prever los problemas antes de construir. La revisión de seguridad parte de aquí.
Qué escribir: seguridad, concurrencia, abuso y datos existentes: qué puede salir mal y qué regla lo evita.
-->

## Datos

<!-- Solo si aplica.
Para qué: que la persona apruebe qué se guarda y qué pasa con lo que ya existe.
Qué escribir: qué se guarda, relaciones y migraciones. En negritas, solo lo que borre o transforme datos existentes: cualquier negrita aquí impide la fusión automática.
-->

## Contratos

<!-- Solo si aplica.
Para qué: no romper a quienes usan lo que este cambio expone.
Qué escribir: API, eventos, comandos o integraciones: entrada, salida y errores.
-->

## Interfaz

<!-- Solo si aplica.
Para qué: acordar lo que verá la persona usuaria, también cuando algo falla.
Qué escribir: pantallas, estados (carga, vacío, error) y textos.
-->

## Decisiones

<!-- Solo si hay.
Para qué: recordar por qué se eligió algo y no volver a discutirlo. También registra los riesgos aceptados.
Qué escribir: lo que alguien podría cuestionar después.
- **D-01 · Qué se eligió.** Por qué, y qué se descartó.
-->

## Tareas

<!-- Para qué: dividir el trabajo en pasos que se construyen en orden, con un commit cada uno.
Qué escribir: cada regla necesita al menos una tarea. Nombre en lenguaje simple: se publica en el issue.
- [ ] **T-01 · Qué se logra** (R-01, R-02)
  Detalle técnico opcional: archivos y enfoque.
-->

## Revisión

<!-- Para qué: mostrar si el cambio se validó, si pasó seguridad y qué hallazgos hubo.
Qué escribir: nada al planear. Los resultados los anota el script y los hallazgos `H-xx`, `sdd-review`.
-->
