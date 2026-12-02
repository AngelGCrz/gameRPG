export type ErrorCode =
  | "BAD_REQUEST"
  | "UNKNOWN_REQUEST"
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID_STATE"
  | "STARTER_ALREADY_CHOSEN"
  | "NO_STARTER"
  | "WILD_UNAVAILABLE"
  | "IN_BATTLE"
  | "NO_HEALTHY_CREATURE"
  | "NOT_YOUR_TURN"
  | "INVALID_ACTION"
  | "NOT_ENOUGH_ETHER"
  | "ITEM_MISSING"
  | "PARTY_FULL"
  | "PARTY_MIN"
  | "STORAGE_FULL"
  | "REQUIREMENTS_NOT_MET"
  | "DEBUG_DISABLED";

/** Error de dominio con código estable: el cliente decide cómo mostrarlo. */
export class GameError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GameError";
  }
}

export function assert(condition: unknown, code: ErrorCode, message: string): asserts condition {
  if (!condition) throw new GameError(code, message);
}
