import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { RoomSnapshot } from '../rooms/Room.ts';
import type { FinishedGame, Store } from './Store.ts';

/** SQLite embutido no Node: um único arquivo em volume persistente, sem serviço externo. */
export class SqliteStore implements Store {
  readonly kind = 'sqlite';
  private db: DatabaseSync;
  private stmt!: Record<'save' | 'load' | 'playing' | 'remove' | 'idle' | 'archive' | 'purge', StatementSync>;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
  }

  async init() {
    this.db.exec(`
      PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, phase TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS rooms_phase ON rooms (phase);
      CREATE INDEX IF NOT EXISTS rooms_updated ON rooms (updated_at);
      CREATE TABLE IF NOT EXISTS games (
        room_id TEXT NOT NULL, game INTEGER NOT NULL, white TEXT NOT NULL, black TEXT NOT NULL, result TEXT NOT NULL,
        reason TEXT NOT NULL, pgn TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL, PRIMARY KEY (room_id, game));`);
    this.stmt = {
      save: this.db.prepare(`INSERT INTO rooms (id, phase, rev, data, updated_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET phase = excluded.phase, rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at
        WHERE excluded.rev >= rooms.rev`),
      load: this.db.prepare('SELECT data FROM rooms WHERE id = ?'),
      playing: this.db.prepare(`SELECT data FROM rooms WHERE phase = 'playing'`),
      remove: this.db.prepare('DELETE FROM rooms WHERE id = ?'),
      idle: this.db.prepare('DELETE FROM rooms WHERE updated_at < ?'),
      purge: this.db.prepare('DELETE FROM games WHERE ended_at < ?'),
      archive: this.db.prepare('INSERT OR REPLACE INTO games VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    };
  }
  async save(r: RoomSnapshot) { this.stmt.save.run(r.id, r.phase, r.rev, JSON.stringify(r), r.updatedAt); }
  async load(id: string) {
    const row = this.stmt.load.get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as RoomSnapshot) : null;
  }
  async loadPlaying() { return (this.stmt.playing.all() as { data: string }[]).map((r) => JSON.parse(r.data) as RoomSnapshot); }
  async remove(id: string) { this.stmt.remove.run(id); }
  async removeIdleSince(cutoff: number) { return Number(this.stmt.idle.run(cutoff).changes); }
  async archive(g: FinishedGame) { this.stmt.archive.run(g.roomId, g.game, g.white, g.black, g.result, g.reason, g.pgn, g.startedAt, g.endedAt); }
  async purgeGames(cutoff: number) { return Number(this.stmt.purge.run(cutoff).changes); }
  async healthy() { try { this.db.prepare('SELECT 1').get(); return true; } catch { return false; } }
  async close() { this.db.close(); }
}
