import { defaultGameData } from "@aetherbound/game-data";
import { GameServer, InMemoryStore, type RequestPayload, type RequestType, type ResponseData, type StoreSnapshot } from "@aetherbound/server-core";
import { ServerError, type ServerConnection } from "./ServerConnection";

const STORAGE_KEY = "aetherbound.dev-server.v1";
const PLAYER_ID = "local-player";

/**
 * Servidor de juego ejecutándose en el navegador (modo desarrollo/offline).
 * Cada mensaje se serializa a JSON en ambos sentidos, igual que por WebSocket:
 * el cliente nunca comparte objetos con el servidor y no puede modificarlos.
 * Persiste jugadores y criaturas en localStorage.
 */
export class InProcessServer implements ServerConnection {
  private readonly server: GameServer;
  private readonly store: InMemoryStore;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly latencyMs = 0,
    allowDebug = false,
  ) {
    this.store = InProcessServer.loadStore();
    this.server = new GameServer({ data: defaultGameData(), store: this.store, allowDebug });
    this.server.ensurePlayer(PLAYER_ID);
  }

  async request<K extends RequestType>(type: K, payload: RequestPayload<K>): Promise<ResponseData<K>> {
    const wire = JSON.stringify(payload);
    await this.delay();
    const response = this.server.handle(PLAYER_ID, type, JSON.parse(wire));
    const back = JSON.parse(JSON.stringify(response)) as typeof response;
    this.scheduleSave();
    await this.delay();
    if (!back.ok) throw new ServerError(back.error.code, back.error.message);
    return back.data as ResponseData<K>;
  }

  /** Borra la partida local (útil para probar desde cero). */
  static reset(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* almacenamiento no disponible */
    }
  }

  private delay(): Promise<void> {
    return this.latencyMs > 0 ? new Promise((r) => setTimeout(r, this.latencyMs / 2)) : Promise.resolve();
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.store.snapshot()));
      } catch {
        /* sin persistencia: la partida dura lo que la pestaña */
      }
    }, 300);
  }

  private static loadStore(): InMemoryStore {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return InMemoryStore.fromSnapshot(JSON.parse(raw) as StoreSnapshot);
    } catch (error) {
      console.warn("[dev-server] partida guardada ilegible; se empieza de cero", error);
    }
    return new InMemoryStore();
  }
}
