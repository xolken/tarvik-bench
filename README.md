# Tarvik Bench

Mide cuánto acierta [Tarvik](https://tarvik.co) cuando busca, responde y gobierna el conocimiento de una empresa en español. Aquí están los datos, el puntuador y la salida de cada corrida, para que puedas revisar las cifras y calcularlas otra vez.

Lo hace Xolken, la empresa que construye Tarvik. No es una evaluación independiente.

## Recalcular las cifras

```bash
npm ci
npm run score
```

El comando puntúa otra vez cada archivo de `results/` a partir de las respuestas de Tarvik y falla si alguna cifra no coincide. Las corridas hechas con otros datos u otra versión del puntuador no se recalculan: el comando lo dice, y para hacerlo usa el commit de esa corrida.

## Qué mide

| Grupo | Medida | Qué cuenta |
|---|---|---|
| Búsqueda | recall@5, MRR, nDCG@10 | Si la nota correcta llega, y en qué lugar |
| Búsqueda | Ruido | Preguntas sin respuesta en que la búsqueda entregó notas de todos modos |
| Gobierno | Reglas vencidas | Consultas en que se entregó una regla ya reemplazada |
| Gobierno | Fuera de alcance | Consultas en que se entregó algo de otra área u otra organización |
| Gobierno | Provisional como vigente | Consultas en que algo sin aprobar salió como regla vigente |
| Gobierno | Precedencia | Si la regla del área deja sin efecto a la general |
| Gobierno | Vigencia en una fecha | Si sabe qué regía un día del pasado |
| Gobierno | Paquete de arranque | Si un agente recibe todas las reglas vigentes de su área |
| Preguntar | Respuesta correcta | Si dice lo mismo que la respuesta esperada |
| Preguntar | «No sé» bien dicho | Si calla cuando la respuesta no está |
| Preguntar | Silencio con respuesta | Si calla cuando la respuesta sí estaba |
| Preguntar | Sin respaldo y citas | Si afirma algo que ninguna nota citada dice, y si cada cita respalda su frase |
| Ingesta | Clasificación, duplicados y contradicciones | Si entiende una nota nueva y avisa cuando repite o contradice otra |

Cada proporción lleva sus aciertos, su total y un intervalo de Wilson al 95 %.

## Cómo funciona

- **La empresa es inventada.** «Andina Logística» no existe y ningún dato es de una persona o empresa real. Tiene 205 notas: reglas vigentes y reemplazadas, decisiones, notas provisionales y notas de otras organizaciones que nunca deben aparecer.
- **Son 150 preguntas.** Aquí están 120. Las otras 30 quedan reservadas y sirven para detectar si Tarvik se ajustó al examen: si su cifra se aleja de la publicada, algo anda mal.
- **Cada corrida es desde cero.** Se crea una base de datos nueva, se carga la empresa y se pregunta todo con el mismo código y los mismos modelos de producción.
- **Un modelo de otra familia califica las respuestas.** Tarvik responde con Gemini y califica Claude Haiku 5.5. Sus instrucciones están en `judge/prompt.md`. Antes de cada corrida tiene que pasar una prueba con respuestas malas a propósito; si deja pasar más de 1 de cada 10, no califica.
- **Corre cada semana**, y también cuando una versión cambia la búsqueda, las respuestas o la ingesta. Las cifras malas se publican igual. Una corrida que no termina no se puntúa y queda anotada en `results/runs.jsonl`.

## Límites

- **No puedes repetir las respuestas.** Puedes recalcular las cifras desde la salida publicada, pero generarla de nuevo exige el código de Tarvik, que no es abierto.
- **Las cifras de las reservadas no se pueden comprobar desde afuera.** Solo se publica el total.
- **Las preguntas son verosímiles, no observadas.** Las escribió un modelo, a partir de cómo pregunta la gente según fuentes públicas, y otro las respondió a ciegas para encontrar ambigüedades. Ninguna persona las revisó una por una.
- **El corpus es pequeño.** Son 205 notas cortas; una empresa real tiene muchas más y peor escritas. El examen puede ser fácil.
- **El juez se equivoca a veces.** En la segunda corrida privada, otro modelo revisó 20 de las respuestas que aprobó y coincidió en las 20. Ninguna persona las ha revisado, y las corridas automáticas no llevan esa segunda revisión.
- **El gobierno se mide en la búsqueda**, no en cada pantalla de Tarvik. El alcance se prueba entre áreas y entre organizaciones; los permisos de cada persona dentro de una organización, no.
- **Las reglas vencidas y lo provisional se cuentan sobre las consultas en que Tarvik entregó algo.** Donde no entrega nada no puede fallar. Un cero sobre 100 consultas todavía es compatible con una tasa real de hasta 3,7 %.
- **No mide la velocidad**: la base de la corrida no es la de producción.
- **No es comparable con LoCoMo ni LongMemEval**, que miden la memoria de una conversación en inglés.

### Un cambio hecho por el propio bench

La primera corrida privada mostró que Tarvik callaba en 5 de 68 preguntas que sí tenían respuesta: encontraba la nota y luego la descartaba. Se corrigió antes de la primera publicación, con las preguntas publicadas y sin mirar las reservadas. Por eso las cifras publicadas aquí son posteriores a ese arreglo.

## Qué hay en cada carpeta

- `data/`: las notas, las preguntas publicadas y los casos de ingesta.
- `src/`: el lector de datos y el puntuador, iguales a los que usa la corrida.
- `judge/`: las instrucciones del juez y su prueba.
- `results/`: un archivo por corrida, con cifras, respuestas y veredictos; `runs.jsonl` anota el costo de cada corrida desde la primera publicada, también de las que fallan.

## Licencias

El código va bajo MIT (`LICENSE`) y los datos bajo CC BY 4.0 (`LICENSE-DATA`). ¿Encontraste una pregunta mal planteada o una respuesta esperada errada? Abre un issue.
