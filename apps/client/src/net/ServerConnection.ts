import type { ErrorCode, RequestPayload, RequestType, ResponseData } from "@aetherbound/server-core";

export class ServerError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ServerError";
  }
}

/**
 * Canal con el servidor autoritativo. Implementaciones: InProcessServer (hoy,
 * servidor en el navegador para desarrollo) y SocketConnection (WebSocket).
 * El resto del cliente solo conoce esta interfaz.
 */
export interface ServerConnection {
  request<K extends RequestType>(type: K, payload: RequestPayload<K>): Promise<ResponseData<K>>;
}
