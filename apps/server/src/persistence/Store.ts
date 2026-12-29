import type { RoomSnapshot } from '../rooms/Room.ts';

export interface FinishedGame {
  roomId: string;
  game: number;
  white: string;
  black: string;
  result: string;
  reason: string;
  pgn: string;
  startedAt: number;
  endedAt: number;
}

/** Porta de persistência. O domínio não conhece o banco; só este contrato. */
export interface Store {
  readonly kind: string;
  init(): Promise<void>;
  save(room: RoomSnapshot): Promise<void>;
  load(id: string): Promise<RoomSnapshot | null>;
  loadPlaying(): Promise<RoomSnapshot[]>;
  remove(id: string): Promise<void>;
  removeIdleSince(cutoff: number): Promise<number>;
  archive(game: FinishedGame): Promise<void>;
  /** Expurga partidas encerradas antes de `cutoff` (prazo de retenção informado ao jogador). */
  purgeGames(cutoff: number): Promise<number>;
  healthy(): Promise<boolean>;
  close(): Promise<void>;
}
