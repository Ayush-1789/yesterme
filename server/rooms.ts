import { ROOM_SEATS, type Player, type ServerMessage } from '../src/net/messages.ts';

/** The part of a WebSocket a room needs. */
export interface Connection {
  send(data: string | Uint8Array): void;
  close(): void;
}

interface Seat {
  /** Known only to that player, so a dropped connection can come back to its own seat. */
  id: string;
  page: number;
  connection: Connection | null;
  leftAt: number;
}

interface Room {
  seats: (Seat | null)[];
}

export interface Member {
  room: string;
  seat: number;
  connection: Connection;
}

/** Players who opened the same link. Nothing is stored: after a restart everyone simply joins again. */
export class Rooms {
  private readonly rooms = new Map<string, Room>();

  private readonly seats: number;
  private readonly mostRooms: number;
  private readonly keepEmptyMs: number;

  constructor({ seats = ROOM_SEATS, mostRooms = 200, keepEmptyMs = 10 * 60_000 } = {}) {
    this.seats = seats;
    this.mostRooms = mostRooms;
    this.keepEmptyMs = keepEmptyMs;
  }

  get size(): number {
    return this.rooms.size;
  }

  /** Null if there is no place left. wanted: the seat this player had before the server forgot. */
  join(code: string, id: string, page: number, wanted: number | null, connection: Connection, now = Date.now()): Member | null {
    let room = this.rooms.get(code);
    if (!room) {
      this.tidy(now);
      if (this.rooms.size >= this.mostRooms) return null;
      room = { seats: Array.from({ length: this.seats }, () => null) };
      this.rooms.set(code, room);
    }
    const seat = this.seatFor(room, id, wanted);
    if (seat === null) return null;
    const before = room.seats[seat];
    room.seats[seat] = { id, page, connection, leftAt: 0 };
    // The old one may not have noticed yet that it is dead.
    before?.connection?.close();
    this.tell(connection, { t: 'welcome', seat });
    this.announce(room);
    return { room: code, seat, connection };
  }

  leave(member: Member, now = Date.now()): void {
    const room = this.rooms.get(member.room);
    const seat = room?.seats[member.seat];
    // Somebody else may have the seat by now, or the same player with a new connection.
    if (!room || !seat || seat.connection !== member.connection) return;
    seat.connection = null;
    seat.leftAt = now;
    this.announce(room);
  }

  /** Passes something on to everybody else in the room, or only to those whose bit is set in mask. */
  forward(member: Member, data: string | Uint8Array, mask = ~0): void {
    const room = this.rooms.get(member.room);
    if (room?.seats[member.seat]?.connection !== member.connection) return;
    room.seats.forEach((other, i) => {
      if (i !== member.seat && mask & (1 << i)) other?.connection?.send(data);
    });
  }

  tell(connection: Connection, message: ServerMessage): void {
    connection.send(JSON.stringify(message));
  }

  /** Forgets rooms that have been empty for a while. */
  tidy(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      if (room.seats.every((s) => !s || (!s.connection && now - s.leftAt > this.keepEmptyMs))) this.rooms.delete(code);
    }
  }

  private seatFor(room: Room, id: string, wanted: number | null): number | null {
    const { seats } = room;
    const own = seats.findIndex((s) => s?.id === id);
    if (own >= 0) return own;
    if (wanted !== null && wanted < seats.length && !seats[wanted]) return wanted;
    const free = seats.findIndex((s) => !s);
    if (free >= 0) return free;
    // Whoever left first makes way. Links often open in a chat app first and in the browser after that.
    let gone: number | null = null;
    seats.forEach((s, i) => {
      if (!s!.connection && (gone === null || s!.leftAt < seats[gone]!.leftAt)) gone = i;
    });
    return gone;
  }

  private announce(room: Room): void {
    const players: Player[] = room.seats.flatMap((s, seat) => (s?.connection ? [{ seat, page: s.page }] : []));
    for (const s of room.seats) if (s?.connection) this.tell(s.connection, { t: 'players', players });
  }
}
