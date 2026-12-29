import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { actionSchema, authSchema, type ClientEvents, type Color, type MoveRecord, type ServerEvents } from '@regnum/shared';
import type { Config } from './config.ts';
import type { Room, SeatId } from './rooms/Room.ts';
import type { RoomManager } from './rooms/RoomManager.ts';
import { TokenBucket, hashToken, originAllowed } from './security.ts';

interface SocketData { room: Room; seat: SeatId }
export type RealtimeServer = Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>;
type GameSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;

const MAX_SOCKETS_PER_SEAT = 6;
const channel = (room: Room, seat: SeatId) => `${room.id}:${seat}`;

export function createRealtime(http: HttpServer, manager: () => RoomManager, cfg: Config, log: (msg: string, extra?: object) => void) {
  const io: RealtimeServer = new Server(http, {
    path: '/ws',
    serveClient: false,
    maxHttpBufferSize: 4096,
    pingInterval: 5000,
    pingTimeout: 7000,
    connectTimeout: 10_000,
    cors: cfg.allowedOrigins.length ? { origin: cfg.allowedOrigins } : undefined,
    allowRequest: (req, cb) => {
      const ok = originAllowed(req.headers.origin, req.headers.host, cfg.allowedOrigins);
      cb(ok ? null : 'origin', ok);
    },
  });

  const broadcast = (room: Room, kind: 'state' | 'update', move: MoveRecord | null = null) => {
    const now = Date.now();
    for (const color of ['w', 'b'] as const) {
      const seat = room.seats[color];
      if (!seat) continue;
      const target = io.to(channel(room, seat.id));
      if (kind === 'state') target.emit('state', room.fullState(color, now));
      else target.emit('update', room.updateState(color, now, move));
    }
  };

  io.use((socket: GameSocket, next) => {
    void (async () => {
      const auth = authSchema.safeParse(socket.handshake.auth);
      if (!auth.success) return next(new Error('unauthorized'));
      const room = await manager().get(auth.data.roomId);
      if (!room) return next(new Error('not-found'));
      const color = room.colorOfToken(hashToken(auth.data.token));
      if (!color) return next(new Error('unauthorized'));
      const seat = room.seats[color]!.id;
      if ((io.sockets.adapter.rooms.get(channel(room, seat))?.size ?? 0) >= MAX_SOCKETS_PER_SEAT) return next(new Error('rate-limited'));
      socket.data = { room, seat };
      next();
    })().catch((e) => { log('falha na autenticação do socket', { err: String(e) }); next(new Error('server-busy')); });
  });

  io.on('connection', (socket) => {
    const { room, seat } = socket.data;
    const bucket = new TokenBucket(30, 10);
    const colorNow = (): Color => room.colorOfSeat(seat)!;

    void socket.join(channel(room, seat));
    room.connect(seat, Date.now());
    manager().commit(room);
    socket.emit('state', room.fullState(colorNow(), Date.now()));
    broadcast(room, 'update');

    // RTT medido pelo servidor nos pings do próprio transporte; o cliente não o informa.
    let pingAt = 0;
    socket.conn.on('packetCreate', (p) => { if (p.type === 'ping') pingAt = Date.now(); });
    socket.conn.on('packet', (p) => { if (p.type === 'pong' && pingAt) { room.reportRtt(seat, Date.now() - pingAt); pingAt = 0; } });

    socket.on('time', (ack) => { if (typeof ack === 'function' && bucket.take()) ack(Date.now()); });
    socket.on('sync', (ack) => { if (typeof ack === 'function' && bucket.take()) ack(room.fullState(colorNow(), Date.now())); });

    socket.on('action', (raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!bucket.take()) return ack({ ok: false, error: 'rate-limited' });
      const parsed = actionSchema.safeParse(raw);
      if (!parsed.success) return ack({ ok: false, error: 'invalid' });
      const result = room.act(colorNow(), parsed.data, Date.now());
      if (!result.ok) {
        ack({ ok: false, error: result.error });
        if (result.changed) { manager().commit(room); broadcast(room, 'update'); }
        else socket.emit('state', room.fullState(colorNow(), Date.now())); // devolve a verdade a quem divergiu
        return;
      }
      if (result.duplicate) return ack({ ok: true, duplicate: true, rev: room.rev });
      manager().commit(room);
      ack({ ok: true, rev: room.rev });
      broadcast(room, result.broadcast, result.move ?? null);
    });

    socket.on('disconnect', () => {
      room.disconnect(seat, Date.now());
      manager().commit(room);
      broadcast(room, 'update');
    });
  });

  return {
    io,
    broadcast,
    closeRoom(room: Room) {
      for (const seat of ['host', 'guest'] as const) {
        io.to(channel(room, seat)).emit('closed', { reason: 'expired' });
        io.in(channel(room, seat)).disconnectSockets(true);
      }
    },
  };
}
