# Sistema de exploración y mapas

Mundo isométrico 2D explorable en tiempo real, construido con PixiJS 8 y TypeScript estricto. Los mapas se crean en **Tiled** sin tocar código, la simulación es determinista y vive en `game-core` (la misma que usará el servidor), y el cliente ya separa predicción local y autoridad para conectar el multijugador sin reescribir el movimiento.

## 1. Arquitectura

```
                         ┌──────────────────────── WorldScene (orquesta) ────────────────────────┐
 Tiled JSON ─► MapRepository ─► TiledMapParser ─► MapData ─► readMapContent ─► MapContent       │
                                                    │                             │              │
                                                    ▼                             ▼              │
                                           buildCollisionGrid ──────────────► World (modelo)     │
                                                                                  ▲  │           │
   InputManager ─► ActionQueue / ejes ─► Sistemas (paso fijo 60 Hz) ──────────────┘  │           │
                                         PlayerController ◄─► MovementAuthority      │           │
                                         NpcSystem · CreatureSystem · Interaction    ▼           │
                                         Dialogue · Encounter · Transition      ViewBinder ─► PixiJS
                                                     │                          (interpolación)  │
                                                     ▼                                           │
                                                  EventBus ─────────────────────────► UiRoot (HTML)
```

Reglas que mantiene el código:

- **El modelo no conoce PixiJS.** `World` y los actores (`Actor`, `NpcActor`, `CreatureActor`) son datos. Solo `render/`, `world/views/` y `assets/` importan `pixi.js`.
- **Las vistas no modifican el modelo.** `ViewBinder` y `ActorView` leen el estado e interpolan entre pasos.
- **Los sistemas no se conocen entre sí.** Se comunican por `EventBus` (eventos tipados) y `ActionQueue` (pulsaciones que se consumen una sola vez). Única excepción explícita: `EncounterSystem` recibe `CreatureSystem` para retirar la criatura al terminar el combate.
- **La UI es HTML/CSS** y solo escucha eventos o llama a los servicios de cliente (`GameClient`); nunca a la red directamente.
- **`WorldScene` es el único punto que conoce a todos** (composición), y `core/Game.ts` es la raíz que crea las dependencias.

### Bucle de juego

`FixedStepLoop` ejecuta la simulación a 60 Hz fijos, independientemente del framerate. En cada paso: `beginStep()` de cada actor (guarda la posición previa) → `authority.update()` → sistemas en orden. El render usa `alpha` (fracción del paso siguiente) para interpolar posiciones, así que el movimiento es suave a 30, 60 o 144 FPS.

## 2. Módulos

| Módulo | Archivo(s) | Responsabilidad |
| --- | --- | --- |
| Reglas compartidas | `packages/game-core` | `IsoProjection` (tile ↔ pantalla, profundidad), `CollisionGrid`, `moveWithCollision` (círculo contra rejilla, deslizamiento por ejes), `stepMovement` (8 direcciones con velocidad constante en pantalla), `Rng` determinista |
| Inicialización | `core/Game.ts`, `main.ts` | `new Application()` + `await app.init()`, creación y cableado de dependencias, ticker |
| Configuración | `core/config.ts` | Paso de simulación, chunks, zoom, cámara, parámetros de URL |
| Eventos | `core/events.ts`, `core/EventBus.ts`, `core/ActionQueue.ts` | Bus tipado, modo de juego (`explore`, `dialogue`, `battle`, `menu`, `transition`), cola de acciones |
| Mapas | `map/TiledMapParser.ts`, `map/MapData.ts`, `map/MapContent.ts`, `map/MapRepository.ts` | Leer Tiled, validarlo con errores legibles, clasificar objetos por tipo |
| Recursos | `assets/AssetManager.ts`, `assets/PlaceholderArt.ts` | Tilesets troceados por gid, sprites por clave, arte de marcador de posición, liberación al cambiar de mapa |
| Cámara | `camera/Camera.ts` | Seguimiento suave, zoom suave, límites del mapa, zoom base según la altura de la ventana, posición entera (sin costuras) |
| Render | `render/RenderLayers.ts`, `render/GroundRenderer.ts`, `render/CullingSystem.ts`, `render/DebugOverlay.ts` | Capas (suelo como render group, entidades con Y-sorting, overlay), suelo por chunks de 16×16, animación de tiles de Tiled, culling por rectángulo de vista, depuración (F3) |
| Entrada | `input/InputManager.ts` | Teclado → ejes y acciones; retiene toques más cortos que un paso; rueda → zoom |
| Modelo | `world/World.ts`, `world/Entity.ts`, `world/collisionBuilder.ts` | Estado del mapa, actores, rejilla de colisión |
| Sistemas | `world/systems/*` | Jugador (predicción y reconciliación), NPC, criaturas, interacción, diálogo, encuentros, transiciones |
| Vistas | `world/views/*` | `ActorView` (sombra, cuerpo, nombre, animación), `ViewBinder`, marcador de interacción |
| Red | `net/MovementAuthority.ts`, `net/LocalAuthority.ts`, `net/InterpolationBuffer.ts` | Contrato con la autoridad del movimiento, servidor simulado local, interpolación de entidades remotas |
| UI | `ui/UiRoot.ts`, `style.css` | Nombre del mapa, indicador de interacción, diálogo, encuentro, fundidos, panel de depuración |

### Profundidad y capas

- **Suelo**: tiles en chunks, pintados por diagonales (`i + j`), en un contenedor con `isRenderGroup: true`.
- **Entidades**: un único contenedor con `sortableChildren`; `zIndex = x + y` en espacio de tiles (el pie del objeto). Para objetos con huella (edificios) se usa el centro de la huella. Así árboles, edificios, NPC y jugador se tapan correctamente entre sí.
- **Overlay**: marcador de interacción y depuración, siempre encima.

### Rendimiento

- Culling explícito: los chunks y objetos estáticos tienen bounds precalculados; cada frame se comparan con el rectángulo de la cámara (más un margen) y se cambia `visible`. En la vista inicial del mapa de demostración quedan unos 160 nodos visibles (chunks, objetos y actores).
- Texturas de tiles compartidas por gid (una sola imagen de tileset en GPU) y `scaleMode: "nearest"`.
- La animación de tiles cambia la textura solo cuando cambia el frame.
- El arte de marcador se genera una vez por clave y se reutiliza.

## 3. Mapas con Tiled

### Decisión: Tiled, no editor propio

| Criterio | Tiled | Editor propio |
| --- | --- | --- |
| Mapas isométricos, capas, objetos, propiedades | Sí, maduro | Habría que construirlo |
| Coste | Gratis, multiplataforma | Meses de desarrollo y mantenimiento |
| Formato abierto (JSON) | Sí | A definir |
| Datos de juego específicos (tablas de aparición complejas, diálogos ramificados) | Limitado a propiedades | Total |

Se usa **Tiled** para la geometría y la colocación, y los datos que no encajan en propiedades simples (tablas de aparición por hora/clima, diálogos ramificados) irán a archivos de datos referenciados por clave. Un editor propio solo compensaría para esas herramientas de datos, no para los mapas.

### Configuración del mapa

- **Orientación**: isométrica. **Tamaño de tile**: 64×32 (el arte de marcador asume este tamaño).
- **No infinito.** Formato de capa: CSV o JSON sin comprimir.
- **Tileset incrustado** en el mapa (Tileset → Embed Tileset) y de imagen única.
- Propiedades del mapa: `displayName` (string), `music` (string), `region` (string: región de hora/clima en `environment.json`).
- Exportar como JSON en `apps/client/public/maps/<clave>.json`. La clave es el nombre del archivo y es la que usan las transiciones.

### Tiles

Propiedades por tile en el tileset:

| Propiedad | Tipo | Efecto |
| --- | --- | --- |
| `walkable` | bool | `false` bloquea el paso (agua, muros) |
| `terrain` | string | Etiqueta de terreno (reservada para sonidos de pasos, encuentros por terreno) |

Las **animaciones de tile** de Tiled (editor de animación) se reproducen tal cual. Se pueden apilar varias capas de tiles (suelo, detalles); una capa con la propiedad `collision = true` se trata como capa de colisión invisible.

### Objetos

Se clasifican por **Class** (campo `type`/`class`), no por el nombre de la capa: las capas sirven solo para organizar. En mapas isométricos, Tiled mide las coordenadas de objeto en unidades de `tileheight`; el parser las convierte a tiles.

| Class | Forma | Propiedades | Comportamiento |
| --- | --- | --- | --- |
| `tree` | punto | `variant`: `oak` \| `pine` | Bloquea su tile |
| `rock` | punto | `size`: `small` \| `large` | Bloquea su tile |
| `crystal` | punto | — | Bloquea su tile |
| `bush` | punto | — | Decorativo, no bloquea |
| `building` | rectángulo (huella) | `style`: `house_blue` \| `house_red` \| `house_green` \| `sanctuary`; `label` | Bloquea la huella |
| `cave_entrance` | rectángulo | — | Bloquea la huella |
| `sign` | punto | `text` (admite saltos de línea) | Interactuable, bloquea |
| `resonance_stone` | punto | `text` | Interactuable, bloquea |
| `npc` | punto | `key` (clave estable para misiones; debe coincidir con `quests.json → npcs`), `displayName`, `look` (`mentor`, `merchant`, `kid`, `fisher`, `guard`, `villager`), `wanderRadius` (tiles), `dialogue` (líneas separadas por `\|`) | Deambula y habla |
| `creature_zone` | rectángulo | `table` (tabla de `packages/game-data/data/encounters.json`), `max`, `respawnSeconds` | Zona de aparición: qué aparece lo decide el servidor (ver [criaturas.md](criaturas.md)) |
| `transition` | rectángulo | `targetMap`, `targetSpawn` | Cambia de mapa al entrar |
| `player_spawn` | punto | nombre del objeto = nombre del punto | `default` es obligatorio |

Cualquier objeto decorativo acepta `blocking = false` para no bloquear. Los tipos desconocidos se ignoran con un aviso en consola, y `npm test` comprueba que los mapas de demostración no tengan avisos, que sus puntos de aparición y transiciones no estén bloqueados y que cada transición apunte a un punto existente.

### Flujo de trabajo

1. Abrir `apps/client/public/maps/brezal.json` en Tiled (o crear un mapa nuevo con la configuración anterior).
2. Pintar tiles y colocar objetos con su Class y propiedades.
3. Guardar/exportar como JSON en `public/maps/`.
4. Recargar el navegador. Con `?debug` o F3 se ven los tiles bloqueados (rojo), las zonas de criaturas (verde) y las transiciones (amarillo).

> `npm run maps` regenera los mapas de demostración desde el script y **sobrescribe** las ediciones hechas en Tiled. Úsalo solo para restaurarlos.

### Añadir un tipo de objeto nuevo

1. Añadir una regla en `DECOR_RULES` (`map/MapContent.ts`) con `blocking` y la clave de sprite, o un `case` si tiene comportamiento.
2. Añadir su arte (marcador en `PlaceholderArt.ts` o arte final, ver abajo).

## 4. Sustituir el arte de marcador

Todo el arte se pide por clave al `AssetManager`. Para usar arte final sin tocar el resto del código:

```ts
const sheet = await Assets.load("/art/characters.json"); // spritesheet de TexturePacker
assets.registerSprite("char:player:front", { texture: sheet.textures["player_front.png"], anchorX: 0.5, anchorY: 1 });
```

`anchorX/anchorY` es el punto de apoyo en el suelo (el pie del personaje, o la esquina superior de la huella en edificios). Los tiles se cambian sustituyendo `tileset.png` (o el tileset en Tiled). Claves actuales: `tree:oak`, `tree:pine`, `rock:small`, `rock:large`, `crystal`, `bush`, `sign`, `resonance_stone`, `building:<style>:<w>x<h>`, `cave_entrance:<w>x<h>`, `char:<look>:front|back`, `creature:<especie>`, `shadow`.

Para animaciones por frames, `ActorView` es el único punto a cambiar: sustituir el `Sprite` del cuerpo por un `AnimatedSprite` con clips `idle`/`walk` por dirección. La animación procedural actual (rebote y respiración) se mantiene como alternativa.

## 5. Integración del multijugador

El cliente ya funciona como lo hará en línea; lo que cambia es quién tiene la autoridad.

| Pieza | Hoy (local) | En línea |
| --- | --- | --- |
| Movimiento del jugador | `LocalAuthority` ejecuta `stepMovement` con latencia simulada | `SocketAuthority`: envía `move.input` (agrupando 4 entradas por mensaje a 15 Hz) y recibe `ackSeq` + estado en `world.snapshot` |
| Predicción y reconciliación | `PlayerController` (ya implementado) | Sin cambios |
| Colisión | `buildCollisionGrid` + `game-core` | El servidor ejecuta las mismas funciones sobre el mismo JSON de Tiled |
| NPC y criaturas | `NpcSystem` y `CreatureSystem` en el cliente | En el servidor; el cliente recibe entidades en snapshots y las dibuja con `InterpolationBuffer` (100 ms de retraso) |
| Encuentros | `EncounterSystem` detecta el contacto y pide `battle.startWild` al servidor (ya autoritativo, ver [criaturas.md](criaturas.md)) | El servidor validará además la distancia con su propia posición del jugador |
| Transiciones | `TransitionSystem` | El servidor valida la zona y responde con `world.enterZone` |
| Otros jugadores | — | Nuevos `ActorView` alimentados por `InterpolationBuffer` |

Pasos concretos:

1. Implementar `SocketAuthority` con la interfaz `MovementAuthority` y sustituir `LocalAuthority` en `core/Game.ts`.
2. Mover `buildCollisionGrid`, `readMapContent` y `parseTiledMap` a un paquete compartido (no dependen de PixiJS) para que el servidor cargue los mismos mapas.
3. Sustituir `NpcSystem`/`CreatureSystem` por un `RemoteEntitySystem` que aplique snapshots; `ViewBinder` ya hace altas y bajas por diff.
4. Convertir `EncounterSystem` y `TransitionSystem` en emisores de peticiones al servidor.

Con `?latency=200` se puede comprobar hoy que la predicción no produce correcciones con el mismo mapa en ambos lados (también lo cubre una prueba unitaria y la e2e).

## 6. Pruebas

| Tipo | Dónde | Qué cubre |
| --- | --- | --- |
| Unitarias | `packages/game-core/test` | Proyección isométrica, colisión (paredes, deslizamiento, desplazamientos grandes), determinismo y velocidad constante en 8 direcciones |
| Unitarias | `apps/client/test` | Parser de Tiled con los mapas reales, contenido y colisión de los mapas, interpolación, reconciliación con 200 ms de latencia |
| e2e | `tools/e2e/exploration.e2e.mjs` | Diálogo, bloqueo del movimiento en diálogo, colisión con edificio, encuentro y huida, ida y vuelta a la cueva, latencia, errores de consola |

## 7. Limitaciones conocidas y siguientes pasos

- **Muros altos**: los muros de la cueva son tiles planos. Los tiles más altos que 32 px se alinean por la base, pero para que tapen correctamente a los personajes deben ir en una capa ordenada con las entidades. Siguiente paso: capa de tiles `walls` dibujada en `entities` con `zIndex` por tile.
- **Control táctil**: no hay joystick virtual todavía (la arquitectura lo admite como otra fuente en `InputManager`).
- **Audio**: la propiedad `music` del mapa se lee, pero el `AudioManager` no está implementado.
- **Ciclo día/noche y clima**: previstos como filtro de color sobre `RenderLayers.root` y partículas en `overlay`.
- **Tilesets externos (`.tsj`)** y colecciones de imágenes no están soportados; el parser lo indica con un error claro.
- El vacío fuera del rombo del mapa se ve oscuro; el arte final debería rodear los mapas con bordes (agua, acantilados, bosque).
