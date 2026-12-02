# Aetherbound: Ecos de Vael

RPG online de captura de criaturas, 2D isométrico. Este repositorio contiene el **sistema de exploración y mapas** (cliente PixiJS 8), el **sistema de criaturas** (especies, ejemplares, encuentros, combate, captura, progresión y colección) y su lógica de servidor autoritativa.

## Requisitos

- Node.js 20+ (probado con 24)
- Para la prueba e2e: Google Chrome o Chromium instalado

## Puesta en marcha

```bash
npm install
npm run dev          # http://localhost:5173
```

Controles: **WASD / flechas** mover · **Shift** correr · **E / Espacio / Enter** interactuar · **C / Tab** colección · **I** inventario · **J** misiones · **rueda o + / −** zoom · **F3** capa de depuración · **Esc** cerrar. En combate: **1–5** opciones del menú, **Espacio** en la Sintonía.

Parámetros de URL útiles:

| Parámetro | Efecto |
| --- | --- |
| `?debug` | Panel de depuración y capa de colisión; teclas **N** (hora) y **K** (clima) en el servidor; expone `window.__aetherbound` para pruebas |
| `?reset` | Borra la partida local (el servidor en el navegador guarda en `localStorage`) |
| `?latency=150` | Latencia simulada (ms) para probar la predicción y la reconciliación del movimiento |
| `?map=cueva` | Mapa inicial |

## Scripts

| Script | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo (Vite) |
| `npm run build` | Comprobación de tipos + build de producción |
| `npm test` | Pruebas unitarias (Vitest) |
| `npm run e2e` | Recorrido completo en un navegador real: exploración, combate, captura, colección (requiere `npm run dev`; `BASE_URL` y `CHROME_PATH` configurables) |
| `npm run sim` | Simulador de balance: miles de combates con el motor del servidor (`-- --level 50 --battles 200 --out reports/balance.md`) |
| `npm run maps` | **Regenera** el tileset y los mapas de demostración (sobrescribe `apps/client/public/maps`) |

## Estructura

```
packages/game-core/   reglas puras y deterministas (isometría, colisión, movimiento, stats, elementos, captura, XP, combate)
packages/game-data/   datos de diseño en JSON (especies, habilidades, encuentros…) + validación
packages/server-core/ lógica de servidor autoritativa (encuentros, combate PvE y PvP, captura, progresión, colección, clasificación, torneos)
apps/client/          cliente PixiJS 8 + Vite
  public/maps/        mapas Tiled (JSON) y tileset
tools/map-gen/        generadores de arte y mapas de marcador de posición
tools/e2e/            prueba e2e con playwright-core
tools/balance-sim/    simulador de balance (informes en reports/)
docs/                 documentación técnica
```

Control del proyecto: [GDD](docs/GDD.md) · [Arquitectura](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Base de datos](docs/DATABASE.md) · [Sistemas](docs/GAME_SYSTEMS.md) · [Changelog](docs/CHANGELOG.md).

Guías por sistema: [docs/exploracion.md](docs/exploracion.md) (mundo y mapas) · [docs/criaturas.md](docs/criaturas.md) (criaturas, encuentros, captura y colección) · [docs/combate.md](docs/combate.md) (motor de combate, PvP, balance y simulación).
