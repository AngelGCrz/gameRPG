# Sistema de criaturas

Especies, ejemplares, encuentros, combate previo a la captura, captura, progresión y colección. Todas las operaciones importantes se deciden en el **servidor** (`packages/server-core`). Las reglas son funciones puras en `packages/game-core`, y las especies, habilidades, evoluciones, rarezas y probabilidades son **archivos JSON** en `packages/game-data/data`. Añadir una criatura no requiere tocar código.

## 1. Arquitectura

```
packages/game-data/data/*.json ──► buildGameData() (valida todo) ──► GameData (registro inmutable)
                                                                         │
packages/game-core (reglas puras)                                        ▼
  stats · elementos · captura · XP/evolución · motor de combate ──► packages/server-core
                                                                   GameServer.handle(playerId, tipo, payload)
                                                                     ├─ EncounterService   (apariciones)
                                                                     ├─ BattleService      (combate + captura)
                                                                     ├─ ProgressionService (XP, evolución, Sendas, habilidades)
                                                                     ├─ CollectionService  (equipo, almacén, favoritos)
                                                                     ├─ CodexService       (registro de especies)
                                                                     └─ Store              (hoy en memoria; mañana PostgreSQL/Redis)
                                                                         ▲  mensajes JSON
apps/client: GameClient ─► ServerConnection ─ InProcessServer (hoy) / SocketConnection (en línea)
             ▲
   UI (BattleScreen, CollectionScreen, StarterScreen) y sistemas (CreatureSystem, EncounterSystem)
```

**Servidor en el navegador (modo actual).** Como aún no hay backend, `InProcessServer` ejecuta el `GameServer` dentro del navegador y **serializa cada mensaje a JSON en ambos sentidos**, igual que haría un WebSocket. El cliente nunca comparte objetos con el servidor. Persiste la partida en `localStorage` (`?reset` la borra). Para pasar a online:

1. El gateway WebSocket de NestJS llama a `GameServer.handle(sessionPlayerId, t, d)`; `server-core` no depende del navegador ni de Node.
2. En el cliente, `SocketConnection` implementa `ServerConnection` y sustituye a `InProcessServer` en `core/Game.ts`. `server-core` deja de empaquetarse en el cliente.
3. `InMemoryStore` se sustituye por un `Store` sobre PostgreSQL (jugadores, criaturas) y Redis (salvajes, combates en curso), con la misma interfaz.

### Reglas de dependencia

- `game-core` no conoce los datos concretos: recibe definiciones como parámetros.
- `game-data` depende solo de los tipos de `game-core`.
- `server-core` depende de los dos; el cliente solo usa `game-data` para presentación (nombres, colores, apariencia).
- La UI llama a `GameClient`, nunca a la red; `GameClient` es el único que conoce el protocolo.

## 2. Modelo de datos

### Especie (dato de diseño, inmutable y compartido)

`SpeciesDef` en `game-core/src/creatures/defs.ts`; valores en `data/species.json`.

| Campo | Contenido |
| --- | --- |
| `id`, `name`, `description` | Identidad y texto del Códice |
| `elements` | 1–2 elementos de `elements.json` |
| `rarity` | Id de `rarities.json` (afecta a probabilidad de captura y aparición, **nunca** a las stats) |
| `baseStats` | `hp`, `atk`, `def`, `pow`, `res`, `spd` |
| `xpGroup`, `baseXp` | Curva de experiencia y XP que da al ser derrotada |
| `learnset` | `{ level, ability }`: habilidades disponibles y nivel de aprendizaje |
| `evolutions` | `{ to, minLevel?, item?, minBond?, conditions? }`: varias rutas posibles al mismo destino |
| `paths` | Sendas (especializaciones) disponibles |
| `habitats` | Biomas (informativo, Códice) |
| `appearance` | Color, acento, tamaño y paletas por variante (`prisma`, `alpha`) |
| `overworld` | Comportamiento en el mapa (`wander`, `curious`, `shy`) y velocidad |

Las **condiciones de aparición** no están en la especie: están en `encounters.json`, porque la misma especie aparece con condiciones distintas según la zona.

### Ejemplar (dato del jugador, persistido en servidor)

`CreatureInstance`:

| Campo | Contenido |
| --- | --- |
| `id`, `speciesId`, `ownerId` | Identidad (id generado siempre en servidor), especie (cambia al evolucionar) y propietario |
| `level`, `xp`, `hp` | Progreso y vida actual |
| `potential` | 0–5 por stat: la característica individual ("genética") |
| `natureId` | Naturaleza: +10 % a una stat y −10 % a otra |
| `learned`, `equipped` | Repertorio aprendido y las hasta 4 habilidades equipadas |
| `pathId` | Senda elegida |
| `bond` | Vínculo 0–10 (sube al ganar combates; requisito de algunas evoluciones) |
| `variant`, `specialRarity` | `normal` / `prisma` / `alpha` |
| `caughtAt`, `caughtLevel`, `origin` | Fecha, nivel y origen (`wild`, `starter`, `gift`) |
| `nickname`, `favorite` | Personalización |

Las **stats finales no se guardan**: se calculan siempre con `computeStats(especie, nivel, potencial, naturaleza, senda)`. No puede haber stats "editadas" en base de datos.

```
HP   = ⌊(2·base·nivel/100 + nivel + 10) · (1 + 0,02·potencial) · senda⌋
Stat = ⌊(2·base·nivel/100 + 5) · (1 + 0,02·potencial) · naturaleza · senda⌋
```

### Otros archivos de datos

| Archivo | Contenido |
| --- | --- |
| `elements.json` | 10 elementos con su lista de ventajas y reglas (×1,5 / ×0,67, tope ×2, suelo ×0,45, afinidad ×1,2) |
| `rarities.json` | Rarezas con `catchBase` |
| `natures.json` | 12 naturalezas |
| `abilities.json` | 28 habilidades: elemento, categoría, poder, precisión, coste de Éter, prioridad y efectos (estado, cambio de stat, curación) |
| `paths.json` | Sendas con modificadores de stats |
| `items.json` | Sellos (multiplicador y bonos condicionados por hora, clima o elemento del objetivo), curación y objetos evolutivos |
| `encounters.json` | Tablas por zona: entradas con peso, niveles y condiciones; encuentros especiales con probabilidad propia; probabilidad de Prisma |
| `environment.json` | Duración del día y sus fases; clima por región |
| `progression.json` | Nivel máximo, nivel de las Sendas, tamaño del equipo, almacén, reglas de Sintonía y contenido inicial del jugador (las reglas de combate están en `combat.json`, ver [combate.md](combate.md)) |

`buildGameData` valida al arrancar: ids únicos, todas las referencias cruzadas (habilidades, elementos, rarezas, evoluciones, objetos, tablas), rangos numéricos y condiciones. Lista **todos** los errores de una vez.

## 3. Ejemplos incluidos (16 especies)

| Línea | Elementos | Qué demuestra |
| --- | --- | --- |
| Tallux → Basaltor → Monolarch | Roca → Roca/Metal | Evolución por nivel (16, 36); Alfa en el prado |
| Zumbit → Voltaris → Fulgurath | Volt → Volt/Viento | Dos rutas: nivel 36, **o** nivel 30 durante una tormenta |
| Nubrí → Ondrel → Maelstrin | Marea → Marea/Umbra | La última evolución solo de **noche**; más Nubrí con lluvia |
| Chispel → Ascuano | Ígneo | Aparece solo de día con cielo despejado o calor |
| Brotín → Frondal | Flora | Evolución por **vínculo** (nivel 18 y vínculo 3) |
| Nocthel → Lunafel | Umbra → Umbra/Lumen | Solo **de noche** (o en la cueva); evoluciona con **Piedra Lunar** de noche |
| Escarchín | Escarcha | Rara, solo en la cueva; Alfa especial |

## 4. Encuentros y captura

### Aparición

1. El cliente coloca una zona `creature_zone` en Tiled con la propiedad `table` (por ejemplo, `brezal-prado`).
2. `CreatureSystem` pide `encounter.spawn { region, table }`.
3. El servidor calcula la hora y el clima de la región (deterministas a partir de su reloj), filtra las entradas por condiciones, tira primero los encuentros especiales y después elige por peso. Decide nivel, variante (Prisma 0,4 % en la demo), **potencial y naturaleza ocultos**, y guarda la aparición como personal del jugador, con caducidad de 10 minutos.
4. El cliente recibe solo `{ wildId, speciesId, level, variant, expiresAt }` y la coloca en un punto transitable de la zona.

### Combate previo y captura

| Paso | Cliente | Servidor |
| --- | --- | --- |
| Contacto | `battle.startWild { wildId }` | Valida propietario, caducidad, que no estés ya en combate y que haya una criatura sana. Registra la especie como vista |
| Turno | `battle.action` (habilidad, cambio, objeto, huir) | Valida habilidad equipada, Éter, objeto en inventario y cambio legal; resuelve el turno con RNG de semilla propia; IA salvaje |
| Captura (1) | `battle.action { kind: "capture", sealId }` | Valida y **consume** el sello; devuelve el reto de Sintonía (3 pulsos) |
| Captura (2) | `battle.captureSync { attemptId, pressesMs }` | Puntúa la Sintonía (×0,8–1,5), calcula la probabilidad y tira 3 "sacudidas". Si acierta, crea el ejemplar con los datos ocultos del salvaje y lo coloca en el equipo o en el almacén |
| Fin | — | Experiencia, niveles, habilidades nuevas, vínculo; si pierdes, el equipo se cura (sin perder objetos) |

```
P = catchBase(rareza) × (1,5 − vida%) × estado × sello × sintonía × (1 + 5 % por intento fallido, máx. +25 %)   ∈ [0, 0,98]
```

Bonos de estado: dormido ×2; paralizado, quemado y envenenado ×1,5. El Sello Nocturno da ×2,5 al atardecer y de noche; el Sello de Marea, ×2 contra criaturas de Marea y ×2,5 si además llueve.

En los eventos del combate, la vida de la criatura salvaje viaja como **fracción** y el daño como 0, para no revelar sus stats.

## 5. Progresión

- **Experiencia**: `xp(L) = factor × L³` por grupo (rápido 0,6, medio 0,8, lento 1,0). La criatura activa recibe el 100 %; las del banquillo, el 50 %. Capturar da la mitad de la XP de vencer. El nivel nunca baja.
- **Habilidades**: al subir de nivel se aprenden las del `learnset`; si hay hueco se equipan solas. `creature.setAbilities` permite equipar 1–4 de las aprendidas.
- **Evolución**: el servidor informa de cada ruta y de lo que falta (`level`, `item`, `bond`, `conditions`). `creature.evolve` revalida, consume el objeto si lo hay, conserva el porcentaje de vida y añade las habilidades de la nueva especie hasta el nivel actual.
- **Sendas**: desde el nivel 30, una de las Sendas de la especie, con modificadores de stats.

## 6. Colección

- **Equipo** de 6 como máximo y 1 como mínimo, más **almacén** de 300 plazas. Una captura con el equipo lleno va al almacén. Se puede mover, intercambiar y reordenar.
- **Filtros y búsqueda** (texto sin tildes en mote, especie y naturaleza; elemento; rareza; favoritos; orden por recientes, nivel, nombre, rareza o especie). Se aplican en el cliente sobre los datos del servidor, porque no modifican nada.
- **Favoritos** y motes (1–12 letras, números o espacios, validados en servidor).
- **Comparación** de dos criaturas lado a lado, con la mejor stat resaltada.
- **Códice**: información revelada por fases. Desconocida: "???". Vista: nombre, elementos y rareza. Capturada: descripción, hábitats y número de ejemplares.

## 7. Validación en servidor (resumen)

| Operación | Qué se valida |
| --- | --- |
| Elegir inicial | Que sea una de las opciones y la primera vez |
| Aparición | Inicial elegido, tabla y región existentes, máximo 40 salvajes activos por jugador |
| Iniciar combate | Salvaje propia, libre y no caducada; no estar en combate; criatura sana |
| Acciones | Habilidad equipada, Éter, objeto en inventario y del tipo correcto, cambio a criatura sana y distinta |
| Captura | Sello existente y en inventario (se consume), id de intento correcto, pulsaciones acotadas (máx. 8, 0–10 s) |
| Experiencia y stats | Solo las calcula el servidor; el cliente nunca las envía |
| Evolución | Ruta existente y todos los requisitos (nivel, objeto, vínculo, hora/clima) en el momento |
| Senda / habilidades | Nivel mínimo, Senda de la especie, habilidades aprendidas, 1–4 |
| Colección | Propiedad de la criatura, límites de equipo y almacén, motes válidos, no estar en combate |
| Payloads | Tipos y rangos de cada campo; peticiones desconocidas rechazadas; `debug.*` solo con `allowDebug` |

Limitación conocida: con el servidor dentro del navegador, un jugador con herramientas de desarrollo puede modificar el servidor local. La protección real llega al desplegar `server-core` detrás del gateway. El código ya está preparado para ello, y las pruebas lo cubren sin navegador. La Sintonía mide tiempos enviados por el cliente; su efecto está acotado a ×1,5, tal como asume el GDD.

## 8. Añadir contenido sin tocar código

**Una criatura nueva:**

1. Añade la especie a `packages/game-data/data/species.json` (copia una existente y cambia `id`, nombre, stats, `learnset`, `evolutions`, `appearance`…).
2. Si usa habilidades nuevas, añádelas a `abilities.json`.
3. Inclúyela en una tabla de `encounters.json` (peso, niveles y, si quieres, `conditions` de hora o clima, o un `special`).
4. `npm test` valida todas las referencias. Al recargar el cliente aparece con arte provisional generado a partir de `appearance`. Para arte final: `assets.registerSprite("creature:<id>:normal", …)`.

**Una zona nueva:** crea la tabla en `encounters.json` y, en Tiled, un rectángulo `creature_zone` con `table` igual al nombre de la tabla. Una prueba comprueba que cada zona de los mapas apunte a una tabla existente.

## 9. Protocolo

`packages/server-core/src/protocol.ts` define cada petición como `[payload, respuesta]`. Las respuestas son `{ ok: true, data }` o `{ ok: false, error: { code, message } }`, con códigos estables (`ITEM_MISSING`, `PARTY_FULL`, `REQUIREMENTS_NOT_MET`…).

`player.get` · `player.chooseStarter` · `env.get` · `encounter.spawn` · `encounter.release` · `battle.startWild` · `battle.action` · `battle.captureSync` · `collection.get` · `collection.moveToParty` · `collection.moveToStorage` · `collection.swap` · `collection.reorderParty` · `collection.setFavorite` · `collection.rename` · `collection.healParty` · `creature.setAbilities` · `creature.evolve` · `creature.choosePath` · `codex.get` · `debug.setEnvironment`

## 10. Pruebas

| Paquete | Qué cubre |
| --- | --- |
| `game-core` (18 de criaturas) | Tabla elemental y topes, fórmulas de stats con naturaleza, potencial y senda, curva de XP, probabilidad de captura y sus límites, Sintonía, bonos de sello, frecuencia de `rollCapture`, requisitos de evolución, prioridad, Éter, sueño, IA salvaje |
| `game-data` | Validez de los datos, errores de referencias, añadir especie solo con datos, tablas y evoluciones inválidas |
| `server-core` (`server.test.ts`) | Inicial, apariciones por hora y clima, especiales y Alfa, datos ocultos, validaciones de combate y captura, captura con equipo lleno, XP y niveles, derrota y huida, determinismo, colección, evoluciones por nivel, objeto, clima y vínculo, Sendas, habilidades, protocolo, persistencia |
| `apps/client` (20 en total) | Búsqueda y filtros de la colección; integridad mapas ↔ tablas de encuentros y regiones; además, las pruebas previas de mapas y red |
| e2e | Elegir inicial, combate, captura con Sintonía, fin del combate, colección (ficha, búsqueda, Códice) y cambio de hora en el servidor |
