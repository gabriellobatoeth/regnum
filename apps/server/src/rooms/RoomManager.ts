import { randomInt } from 'node:crypto';
import { GAME_RETENTION_DAYS, buildPgn, resultToken, type Color, type RoomSummary, type SeatCredentials, type TimeControl } from '@regnum/shared';
import type { Store } from '../persistence/Store.ts';
import { hashToken, newRoomId, newToken } from '../security.ts';
import { Room, type RoomOptions } from './Room.ts';

export interface ManagerHooks {
  /** O estado mudou por ação do tempo (queda de seta), sem ação de jogador. */
  onTimeout(room: Room): void;
  /** O estado foi substituído pelo que outra instância gravou. */
  onReload(room: Room): void;
  onExpire(room: Room): void;
  onPersistError(error: unknown): void;
}

/**
 * Numa troca de versão sem interrupção, a instância antiga segue aceitando lances por um tempo depois de esta iniciar.
 * Nesse intervalo, a cópia em memória pode estar atrasada, e o banco tem a palavra final.
 */
const HANDOVER_MS = 5 * 60_000;

/** Ciclo de vida das salas: criação, reidratação, temporizadores, persistência e expiração. */
export class RoomManager {
  private rooms = new Map<string, Room>();
  private loading = new Map<string, Promise<Room | null>>();
  private timers = new Map<string, NodeJS.Timeout>();
  private writing = new Map<string, Promise<void>>();
  private dirty = new Set<string>();
  private archived = new Set<string>();
  private sweeper: NodeJS.Timeout | null = null;
  private startedAt = Date.now();
  private stopped = false;

  constructor(private store: Store, private opts: RoomOptions & { maxRooms: number }, private hooks: ManagerHooks) {}

  async start(): Promise<number> {
    const playing = await this.store.loadPlaying();
    for (const s of playing) {
      const room = Room.restore(s, this.opts, Date.now());
      this.rooms.set(room.id, room);
      this.schedule(room);
    }
    this.sweeper = setInterval(() => void this.sweep(), 60_000);
    this.sweeper.unref();
    return playing.length;
  }

  get size() { return this.rooms.size; }

  create(nickname: string, color: Color | 'random', timeControl: TimeControl): SeatCredentials | null {
    if (this.rooms.size >= this.opts.maxRooms) return null;
    const hostColor: Color = color === 'random' ? (randomInt(2) ? 'w' : 'b') : color;
    const token = newToken();
    const room = new Room({ id: newRoomId(), timeControl, hostColor, host: { nickname, tokenHash: hashToken(token) }, now: Date.now() }, this.opts);
    this.rooms.set(room.id, room);
    this.persist(room);
    return { roomId: room.id, token, color: hostColor };
  }

  join(room: Room, nickname: string): SeatCredentials | null {
    const token = newToken();
    const color = room.join({ nickname, tokenHash: hashToken(token) }, Date.now());
    if (!color) return null;
    this.persist(room);
    return { roomId: room.id, token, color };
  }

  async get(id: string): Promise<Room | null> {
    const live = this.rooms.get(id);
    if (live) { await this.catchUp(live); return this.rooms.get(id) ?? live; }
    // Duas requisições simultâneas pela mesma sala precisam receber a mesma instância.
    let pending = this.loading.get(id);
    if (!pending) {
      pending = this.store.load(id).then((s) => {
        if (!s) return null;
        const room = Room.restore(s, this.opts, Date.now());
        if (room.expired(Date.now())) return null;
        if (room.outcome) this.archived.add(`${room.id}:${room.game}`);
        this.rooms.set(id, room);
        this.schedule(room);
        return room;
      }).finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  private async catchUp(room: Room): Promise<void> {
    if (Date.now() - this.startedAt > HANDOVER_MS) return;
    const stored = await this.store.load(room.id);
    if (!stored || !room.isBehind(stored)) return;
    room.adopt(stored, Date.now());
    if (room.outcome) this.archived.add(`${room.id}:${room.game}`);
    this.schedule(room);
    this.hooks.onReload(room);
  }

  summary(room: Room): RoomSummary {
    const host = room.seats[room.hostColor]!;
    return {
      roomId: room.id, status: room.phase === 'waiting' ? 'open' : 'full', host: host.nickname,
      guestColor: room.hostColor === 'w' ? 'b' : 'w', timeControl: room.timeControl,
    };
  }

  /** Chamar após qualquer mudança de estado. */
  commit(room: Room): void {
    this.schedule(room);
    this.persist(room);
    if (room.outcome) this.archiveGame(room);
  }

  private schedule(room: Room): void {
    clearTimeout(this.timers.get(room.id));
    this.timers.delete(room.id);
    const ms = room.nextFlagIn(Date.now());
    if (ms === null) return;
    this.timers.set(room.id, setTimeout(() => void this.flag(room), Math.min(ms, 2 ** 31 - 1)));
  }

  private async flag(room: Room): Promise<void> {
    this.timers.delete(room.id);
    await this.catchUp(room).catch(this.hooks.onPersistError); // a seta pode ter caído só nesta cópia
    if (this.stopped || this.rooms.get(room.id) !== room) return;
    if (room.checkFlag(Date.now())) { this.commit(room); this.hooks.onTimeout(room); }
    else this.schedule(room);
  }

  /** Escrita serial por sala: gravações concorrentes são fundidas na mais recente. */
  private persist(room: Room): void {
    this.dirty.add(room.id);
    if (this.writing.has(room.id)) return;
    const run = async () => {
      let attempt = 0;
      while (this.dirty.delete(room.id)) {
        try { await this.store.save(room.snapshot()); attempt = 0; }
        catch (e) {
          this.hooks.onPersistError(e);
          if (++attempt > 4) break;
          this.dirty.add(room.id);
          await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
        }
      }
    };
    this.writing.set(room.id, run().finally(() => this.writing.delete(room.id)));
  }

  private archiveGame(room: Room): void {
    const key = `${room.id}:${room.game}`;
    if (this.archived.has(key)) return;
    this.archived.add(key);
    const white = room.seats.w!.nickname, black = room.seats.b!.nickname;
    const startedAt = room.startedAt ?? room.createdAt;
    this.store.archive({
      roomId: room.id, game: room.game, white, black, result: resultToken(room.outcome), reason: room.outcome!.reason,
      pgn: buildPgn(room.match.history, { white, black, round: room.game, date: new Date(startedAt), timeControl: room.timeControl, outcome: room.outcome }),
      startedAt, endedAt: room.endedAt ?? Date.now(),
    }).catch((e) => { this.archived.delete(key); this.hooks.onPersistError(e); });
  }

  async sweep(now = Date.now()): Promise<void> {
    for (const room of this.rooms.values()) {
      if (room.expired(now)) {
        this.forget(room);
        this.hooks.onExpire(room);
        await this.store.remove(room.id).catch(this.hooks.onPersistError);
      } else if (!room.anyoneConnected && room.phase !== 'playing' && now - room.updatedAt > 15 * 60_000 && !this.writing.has(room.id)) {
        this.forget(room); // permanece no banco; volta à memória se alguém acessar
      }
    }
    await this.store.removeIdleSince(now - 15 * 24 * 3_600_000).catch(this.hooks.onPersistError);
    await this.store.purgeGames(now - GAME_RETENTION_DAYS * 24 * 3_600_000).catch(this.hooks.onPersistError);
  }

  private forget(room: Room): void {
    clearTimeout(this.timers.get(room.id));
    this.timers.delete(room.id);
    this.rooms.delete(room.id);
    for (let g = 1; g <= room.game; g++) this.archived.delete(`${room.id}:${g}`);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.sweeper) clearInterval(this.sweeper);
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    const now = Date.now();
    for (const room of this.rooms.values()) if (room.phase === 'playing') { room.freezeClock(now); this.persist(room); }
    await Promise.allSettled(this.writing.values());
  }
}
