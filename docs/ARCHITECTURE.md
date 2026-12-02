# Arquitectura

Arquitectura implementada y su relación con el diseño aprobado ([Claude Docs: Aetherbound — Arquitectura técnica](https://claude.ai/artifact/2nQ7QJi2ERE2WkJvAdY6Uj)). Principio rector: **el servidor decide, el cliente presenta**. Las reglas son funciones puras compartidas y los datos de diseño viven en JSON.

## Paquetes

```
packages/game-core     reglas puras y deterministas: isometría, colisión, movimiento, stats, elementos,
                       captura, XP y evolución, motor de combate, IA, simulación, Glicko-2, sistema suizo
packages/game-data     datos de diseño en JSON + buildGameData() (validación completa de referencias)
packages/server-core   lógica autoritativa: GameServer.handle(playerId, tipo, payload) + servicios
apps/client            PixiJS 8 + Vite + UI en HTML/CSS
tools/                 generador de mapas, e2e (playwright-core), simulador de balance, guardas de arquitectura
```

### Reglas de dependencia (comprobadas por `tools/architecture/guards.test.ts`)

| Regla | Guarda |
| --- | --- |
| `game-core` y `game-data` no dependen de PixiJS, del navegador ni del servidor | Sí |
| `server-core` no depende de PixiJS ni del cliente | Sí |
| Solo `InventoryService` modifica objetos y monedas | Sí |
| El cliente solo instancia el servidor en proceso en `core/Game.ts` | Sí |
| La UI y el render no hablan con la red ni con el servidor | Sí |
| No se usan APIs obsoletas de PixiJS v7 | Sí |
| `apps → packages`, nunca al revés; sin ciclos | Por estructura de paquetes |

## Topología en ejecución

**Hoy (desarrollo y vertical slice):**

```
Navegador
 ├─ PixiJS (render, cámara, vistas) ◄─ World (modelo) ◄─ sistemas de paso fijo (60 Hz)
 ├─ UI HTML/CSS ◄─ EventBus ─► GameClient (servicios de aplicación)
 └─ ServerConnection = InProcessServer ──JSON──► GameServer (server-core) ──► InMemoryStore ─► localStorage
                       LocalAuthority (movimiento autoritativo simulado con latencia configurable)
```

**Objetivo (paso 16 del roadmap):** `InProcessServer` → `SocketConnection` (WebSocket). Un gateway de NestJS llama a `GameServer.handle` y a `GameServer.tick` cada segundo. `InMemoryStore` → `Store` sobre PostgreSQL (duradero) y Redis (salvajes, combates, colas). `LocalAuthority` → autoridad de movimiento en el servidor de zona con los mismos `game-core/movement` y colisión.

## Cliente

| Capa | Módulos | Responsabilidad |
| --- | --- | --- |
| Composición | `core/Game.ts` | Crea y conecta todo; único sitio que conoce la implementación de la conexión |
| Núcleo | `core/EventBus`, `events`, `ActionQueue`, `FixedStepLoop`, `config` | Eventos tipados, modo de juego, acciones de un solo consumo, bucle fijo |
| Modelo | `world/World`, `Entity`, `systems/*` | Estado del mapa y lógica local (predicción, NPC, interacción, menús…) |
| Render | `render/*`, `world/views/*`, `camera/*`, `assets/*` | Solo presentación; lee el modelo e interpola |
| Red | `net/*`, `services/GameClient` | Contrato con el servidor; la UI solo habla con `GameClient` |
| UI | `ui/*` | Pantallas HTML (combate, colección, inventario, inicial); sin reglas de juego |

## Servidor (`server-core`)

| Servicio | Responsabilidad |
| --- | --- |
| `GameServer` | Fachada: valida payloads, enruta, `tick()` |
| `InventoryService` | **Única puerta** de objetos y monedas: atómico, sin negativos, máximo por pila, libro mayor |
| `EncounterService` | Apariciones por tabla, región, hora y clima; datos ocultos |
| `BattleService` | Combate PvE y captura |
| `ProgressionService` | XP, evolución, Sendas, habilidades |
| `CollectionService`, `CodexService` | Equipo, almacén, favoritos; Códice |
| `EnvironmentService` | Hora del día y clima deterministas por región |
| `PvpService`, `MatchmakingService`, `ChallengeService`, `RankingService`, `TournamentService` | PvP completo |

Las dependencias entre servicios se **inyectan por constructor** (visibles y testeables). `ServerContext` solo contiene infraestructura: datos, store, RNG, reloj e ids.

## Protocolo

`packages/server-core/src/protocol.ts`: cada petición se declara como `[payload, respuesta]`. Las respuestas son `{ ok, data }` o `{ ok: false, error: { code, message } }`, con códigos estables. Todo payload se valida en `GameServer` (`validate.ts`). El `playerId` sale de la sesión, nunca del mensaje.

## Seguridad aplicada

- Combate, captura, XP, stats, objetos, monedas y resultados PvP se calculan solo en el servidor.
- Los ids los genera el servidor; la información oculta (potencial, naturaleza, vida exacta del rival) no viaja al cliente.
- Las operaciones de inventario son atómicas, con libro mayor y motivo.
- Limitación conocida: con el servidor en el navegador, un jugador con herramientas de desarrollo puede manipularlo. Se resuelve en el paso 16 (backend).

## Desviaciones respecto al diseño aprobado

| Diseño | Estado | Motivo |
| --- | --- | --- |
| NestJS + PostgreSQL + Redis | Pendiente (paso 16) | El vertical slice se valida con el servidor en proceso; la interfaz `Store` y la fachada ya están listas |
| Drizzle ORM | Pendiente | Llega con PostgreSQL |
| Preact para la UI | No adoptado: DOM con helpers (`ui/dom.ts`) | Las pantallas actuales no lo justifican; se reevaluará con mercado y social |
| MessagePack para snapshots | Pendiente | Llega con el multijugador real |
| Pnpm + Turborepo | npm workspaces | Menos dependencias con el tamaño actual |
| `dependency-cruiser` | Sustituido por guardas propias en Vitest | Sin dependencia extra; reglas específicas del proyecto |
