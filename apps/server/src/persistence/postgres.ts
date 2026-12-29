import pg from 'pg';
import type { RoomSnapshot } from '../rooms/Room.ts';
import type { FinishedGame, Store } from './Store.ts';

export class PostgresStore implements Store {
  readonly kind = 'postgres';
  private pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 8, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000 });
    // Conexões ociosas podem cair (banco serverless hibernando); o pool abre outra na próxima consulta.
    this.pool.on('error', () => {});
  }

  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY, phase TEXT NOT NULL, rev INTEGER NOT NULL, data JSONB NOT NULL, updated_at BIGINT NOT NULL);
      CREATE INDEX IF NOT EXISTS rooms_phase ON rooms (phase);
      CREATE INDEX IF NOT EXISTS rooms_updated ON rooms (updated_at);
      CREATE TABLE IF NOT EXISTS games (
        room_id TEXT NOT NULL, game INTEGER NOT NULL, white TEXT NOT NULL, black TEXT NOT NULL, result TEXT NOT NULL,
        reason TEXT NOT NULL, pgn TEXT NOT NULL, started_at BIGINT NOT NULL, ended_at BIGINT NOT NULL, PRIMARY KEY (room_id, game));`);
  }
  async save(r: RoomSnapshot) {
    await this.pool.query(
      `INSERT INTO rooms (id, phase, rev, data, updated_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET phase = excluded.phase, rev = excluded.rev, data = excluded.data, updated_at = excluded.updated_at
       WHERE excluded.rev >= rooms.rev`,
      [r.id, r.phase, r.rev, JSON.stringify(r), r.updatedAt]);
  }
  async load(id: string) {
    const { rows } = await this.pool.query<{ data: RoomSnapshot }>('SELECT data FROM rooms WHERE id = $1', [id]);
    return rows[0]?.data ?? null;
  }
  async loadPlaying() {
    const { rows } = await this.pool.query<{ data: RoomSnapshot }>(`SELECT data FROM rooms WHERE phase = 'playing'`);
    return rows.map((r) => r.data);
  }
  async remove(id: string) { await this.pool.query('DELETE FROM rooms WHERE id = $1', [id]); }
  async removeIdleSince(cutoff: number) { return (await this.pool.query('DELETE FROM rooms WHERE updated_at < $1', [cutoff])).rowCount ?? 0; }
  async archive(g: FinishedGame) {
    await this.pool.query(
      `INSERT INTO games VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (room_id, game) DO NOTHING`,
      [g.roomId, g.game, g.white, g.black, g.result, g.reason, g.pgn, g.startedAt, g.endedAt]);
  }
  async purgeGames(cutoff: number) { return (await this.pool.query('DELETE FROM games WHERE ended_at < $1', [cutoff])).rowCount ?? 0; }
  async healthy() { try { await this.pool.query('SELECT 1'); return true; } catch { return false; } }
  async close() { await this.pool.end(); }
}
