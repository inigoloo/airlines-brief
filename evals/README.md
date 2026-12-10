# Evals de The Airlines Brief

Sirven para comprobar que un cambio en `data/criterios.md` o en el texto de una tarea **no empeora** cómo se eligen y puntúan las noticias.

- `casos.json`: noticias reales (sacadas de las correcciones del editor en `data/criterios.md` y de las más votadas en `data/likes.md`) con la decisión correcta: tipo (`destacada`, `breve` o `fuera`), rango de aiScore e `iagImpact` cuando importa.
- `tools/score_evals.py`: puntúa una ejecución.
- `historial.md`: una línea por ejecución guardada.

## Cuándo ejecutarlos

Antes y después de cada cambio en `data/criterios.md` o en el texto de las tareas de Destacadas o de Breves. El cambio se queda solo si la nota no baja. No te fíes de una sola ejecución: haz dos o tres y compara la media.

## Cómo ejecutarlos (en una sesión de Claude con el repositorio clonado)

Pide, con el mismo modelo que usa la tarea que vas a cambiar (Opus para Destacadas, Sonnet para Breves):

> Lee `data/criterios.md`, `data/likes.md` y las secciones QUÉ NOTICIAS BUSCAMOS, PRIORIDADES DEL EQUIPO y CRITERIO DE DESTACADA de la tarea de Destacadas. Para cada caso de `evals/casos.json`, usando SOLO titular, medio y fecha (sin abrir webs, sin buscar y sin mirar el campo `esperado` ni `origen`), decide `tipo` (destacada, breve o fuera), `aiScore` e `iagImpact` ("directo", "indirecto" o vacío). Escribe el resultado en `evals/pred-<etiqueta>.json` y ejecuta `python3 tools/score_evals.py evals/pred-<etiqueta>.json --label "<qué se ha cambiado>" --save`.

Para que la prueba sea justa, la sesión que predice no debe ver el campo `esperado`. Lo más sencillo es darle una copia sin ese campo:
`python3 -c "import json;d=json.load(open('evals/casos.json'));json.dump([{k:v for k,v in c.items() if k not in ('esperado','origen')} for c in d],open('/tmp/casos-ciegos.json','w'),ensure_ascii=False,indent=1)"`

## Añadir casos

Cada vez que el editor corrija una decisión y se apunte en `data/criterios.md`, añade aquí el caso con la decisión correcta. Así el conjunto crece con los errores reales y ningún cambio posterior puede volver a cometerlos sin que se note.
