import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PostgresStore } from '../src/persistence/postgres.ts';
import { SqliteStore } from '../src/persistence/sqlite.ts';
import type { Store } from '../src/persistence/Store.ts';
import type { RoomSnapshot } from '../src/rooms/Room.ts';

/** O mesmo contrato para os dois bancos. O PostgreSQL entra quando TEST_DATABASE_URL aponta para um banco descartável. */
const url = process.env.TEST_DATABASE_URL;
const stores: [string, () => Store][] = [['sqlite', () => new SqliteStore(':memory:')], ...(url ? [['postgres', () => new PostgresStore(url)] as [string, () => Store]] : [])];
const snap = (id: string, over: Partial<RoomSnapshot> = {}) => ({ id, phase: 'playing', rev: 1, updatedAt: 1000, nome: `Ana 'DROP TABLE rooms;-- ♔`, ...over }) as unknown as RoomSnapshot;

describe.each(stores)('persistência em %s', (kind, make) => {
  const store = make(), id = `t${Date.now().toString(36)}`;
  beforeAll(() => store.init());
  afterAll(async () => { for (const s of ['a', 'b', 'c']) await store.remove(id + s); await store.close(); });

  it('grava, atualiza, lê e remove; inicializar de novo não apaga nada', async () => {
    expect(store.kind).toBe(kind);
    await store.save(snap(`${id}a`));
    await store.save(snap(`${id}a`, { rev: 5 }));
    await store.init();
    expect(await store.load(`${id}a`)).toEqual(snap(`${id}a`, { rev: 5 }));
    await store.remove(`${id}a`);
    expect(await store.load(`${id}a`)).toBeNull();
    expect(await store.healthy()).toBe(true);
  });
  it('gravação atrasada não sobrescreve estado mais novo', async () => {
    await store.save(snap(`${id}b`, { rev: 9 })); await store.save(snap(`${id}b`, { rev: 3 }));
    expect((await store.load(`${id}b`))!.rev).toBe(9);
  });
  it('recupera só partidas em andamento e expurga por prazo', async () => {
    await store.save(snap(`${id}c`, { phase: 'finished', updatedAt: 10 } as Partial<RoomSnapshot>));
    const playing = (await store.loadPlaying()).map((r) => r.id);
    expect(playing).toContain(`${id}b`); expect(playing).not.toContain(`${id}c`);
    expect(await store.removeIdleSince(500)).toBeGreaterThanOrEqual(1);
    expect(await store.load(`${id}c`)).toBeNull(); expect(await store.load(`${id}b`)).not.toBeNull();
    const g = { roomId: id, game: 1, white: 'Ana', black: 'Bruno', result: '1-0', reason: 'checkmate', pgn: '1. e4 *', startedAt: 1, endedAt: 100 };
    await store.archive(g); await store.archive(g);
    expect(await store.purgeGames(100)).toBe(0); expect(await store.purgeGames(101)).toBe(1);
  });
});
