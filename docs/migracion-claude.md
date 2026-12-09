# Mudanza de The Airlines Brief a otra cuenta de Claude

Preparado el 9-dic-2026. Este documento recoge todo lo que vive en la cuenta de Claude antigua, para recrearlo en la cuenta nueva (Claude Enterprise, versión web). No contiene contraseñas ni claves.

## Qué NO se muda (no depende de Claude)

- Repositorio de GitHub `inigoloo/airlines-brief` (rama `main`): web, noticias (`data/news.json`), fotos (`img/`), criterios (`data/criterios.md`), agenda (`data/agenda.json`) y la recogida de noticias (`tools/collect_feeds.py`).
- GitHub Actions: `.github/workflows/collect-feeds.yml` (la recogida de noticias). Se lanza a mano o desde las tareas de Claude; no tiene horario propio.
- Cloudflare: el Worker `airlines-brief` (https://airlines-brief.inigoviu.workers.dev), que se publica solo en cada push, y la base de datos D1 `30c260cb-fbd4-4cb7-9c39-ceff23a685b6` (likes, ediciones de la newsletter, configuración, estadísticas).
- El `.exe` del ordenador del editor que crea el borrador de Outlook (llama a `/api/email`, que además registra la edición como enviada).

## Qué hay que rehacer en la cuenta nueva

### 1. Conectores (en la cuenta nueva)

En Enterprise, puede que el propietario de la organización tenga que habilitarlos antes.

| Conector | Para qué | Quién lo usa |
|---|---|---|
| GitHub (app de Claude con acceso a `inigoloo/airlines-brief`) | Leer el repositorio, hacer commit y push, y lanzar el workflow `collect-feeds.yml` (`mcp__github__actions_run_trigger`) | Todas las tareas |
| Cloudflare Developer Platform | Consultar y editar la base de datos D1 (configuración de la newsletter, ediciones, likes) | Mantenimiento manual (no las tareas diarias) |
| Klaviyo | Subir las fotos de las Destacadas (`mcp__Klaviyo__upload_image_from_url`) y obtener una URL pública estable. Ya no se envían emails desde Klaviyo | Tarea de Destacadas |

Si en Enterprise no se puede usar Klaviyo, hay que cambiar el paso 4 (FOTO) de la tarea de Destacadas por otro método de descarga de la imagen. Avisa al Claude de la cuenta nueva.

### 2. Registro de diagnóstico de la tarea de Destacadas

La tarea de Destacadas escribe un registro (`ArtifactData`, collection `config`, doc `daily-run`) en un artefacto de la cuenta antigua: `https://claude.ai/artifact/CFdtLfUYEtmAkpAuA2s94M`. Desde la cuenta nueva no podrá escribir en él. Opciones:
- crear un artefacto nuevo en la cuenta nueva y cambiar la URL en el texto de la tarea; o
- borrar el párrafo «REGISTRO OBLIGATORIO» del texto de la tarea (la tarea ya está preparada para seguir sin registro).

### 3. Tareas programadas (10 en total; 9 del portal)

Todas en hora de Madrid. Cada una arranca una sesión nueva con su texto y su modelo. Los ID de tarea cambian en la cuenta nueva: hay que sustituir en los textos los ID antiguos por los nuevos (ver tabla de correspondencia al final).

| Tarea | Horario (cron) | Modelo | Qué hace |
|---|---|---|---|
| Lanzar recogida RSS | `CRON_TZ=Europe/Madrid 28 11 * * 1-5` | Haiku | Lanza el workflow de recogida |
| Destacadas diarias | `CRON_TZ=Europe/Madrid 40 11 * * 1-5` | Opus | Redacta Destacadas con foto; lanza la traducción |
| Breves diarias | `CRON_TZ=Europe/Madrid 5 12 * * 1-5` | Sonnet | Publica Breves («Más noticias») con traducción incluida |
| Traducción al inglés | `CRON_TZ=Europe/Madrid 35 12 * * 1-5` | Haiku | Traduce lo que falte (respaldo) |
| Vigilante de resultados y operaciones | `CRON_TZ=Europe/Madrid 22 7-20 * * 1-5` | Haiku | Cada hora: recogida, urgentes, conversiones, agenda |
| Lunes mañana · Recogida RSS | `CRON_TZ=Europe/Madrid 28 8 * * 1` | Haiku | Igual que «Lanzar recogida», lunes 8:28 |
| Lunes mañana · Destacadas | `CRON_TZ=Europe/Madrid 40 8 * * 1` | Haiku | Lanza la tarea de Destacadas (pasada del fin de semana) |
| Lunes mañana · Breves | `CRON_TZ=Europe/Madrid 5 9 * * 1` | Haiku | Lanza la tarea de Breves (pasada del fin de semana) |
| Lunes mañana · Traducción | `CRON_TZ=Europe/Madrid 35 9 * * 1` | Haiku | Lanza la tarea de traducción |
| (Otro proyecto) Weekly MRO review | lunes 10:42 | — | No es del portal; solo si quieres mudarlo también |

No hay tareas los fines de semana (para ahorrar uso); el lunes por la mañana cubre el fin de semana.

Quién lanza a quién (por eso los textos llevan ID):
- Destacadas → Traducción (al terminar).
- Vigilante → Destacadas (resultados, compras, conversiones de Breves).
- Las 4 tareas «Lunes mañana» → Recogida (workflow de GitHub), Destacadas, Breves y Traducción.

Permisos: todas se ejecutan sin pedir aprobación (modo automático), porque nadie está delante cuando corren.

### 4. Preferencias y skills de la cuenta

- Preferencias personales (texto en Ajustes):
  - Documentos en inglés salvo los universitarios, que van en español.
  - Antes de hacer algo, explicar cómo se va a proceder y esperar el visto bueno.
  - No eliminar nada nunca sin preguntar.
- Reglas del portal que conviene tener presentes con el Claude nuevo (también están en `data/criterios.md`):
  - responder en español;
  - no meter ni mover noticias a mano: se corrigen los criterios;
  - cada corrección editorial se apunta en `data/criterios.md`;
  - gastar pocos créditos;
  - las tareas tienen que ser autónomas.
- Skills propias (subirlas de nuevo si se quieren): `iag-presentations`, `lm-contract-extractor`.

## Pasos de la mudanza (en este orden)

1. En la cuenta nueva: activa los conectores de GitHub (con acceso a `inigoloo/airlines-brief`), Cloudflare y Klaviyo.
2. Abre una sesión de Claude Code en la web con el repositorio `inigoloo/airlines-brief` y pídele: «Lee docs/migracion-claude.md y crea las tareas programadas, DESACTIVADAS». Primero tiene que crear la de Traducción y la de Destacadas, para conocer sus ID nuevos, y luego las demás con los ID sustituidos.
3. Decide qué hacer con el registro de diagnóstico (apartado 2).
4. En la cuenta antigua: pausa (no borres) las 9 tareas del portal.
5. En la cuenta nueva: activa las 9 tareas. Nunca deben estar activas en las dos cuentas a la vez, porque publicarían por duplicado.
6. Comprueba el primer día: recogida a las 11:28, Destacadas a las 11:40, Breves a las 12:05 y el vigilante cada hora (commits «Agenda: …»).
7. Cuando todo funcione unos días, ya se pueden borrar las tareas de la cuenta antigua.

## Tabla de correspondencia de ID

| Tarea | ID en la cuenta antigua | ID en la cuenta nueva |
|---|---|---|
| Destacadas diarias | `trig_01Ln8za1CBxQhd2r348BwxRk` | |
| Breves diarias | `trig_01Rvc2tk2EaSBHAdrJM7FM9N` | |
| Traducción al inglés | `trig_01WABfdpLtymhtUtpxka3o7F` | |
| Lanzar recogida RSS | `trig_0116vwWnk1GixXu8hSSNAQ3s` | |
| Vigilante | `trig_01Q3c58EEZ7s7bCji4anJ1Qc` | |
| Lunes · Recogida | `trig_01JJVfSaDzVeo4JyF6UyoTAy` | |
| Lunes · Destacadas | `trig_01KafGPaVojgnqoob8ikDVGW` | |
| Lunes · Breves | `trig_01CDc12dyUh9zBqHafiwB6RE` | |
| Lunes · Traducción | `trig_016rDhCwJ7FSjcNU376CV3c6` | |

Los textos exactos de cada tarea están en `docs/migracion-tareas.md`.
