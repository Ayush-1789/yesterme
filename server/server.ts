import { createServer, type Server } from 'node:http';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { ROOM_CODE, type ClientMessage } from '../src/net/messages.ts';
import type { Page } from './files.ts';
import { Rooms } from './rooms.ts';

/** A match sends about 30 messages a second, and setting up direct connections some more. More than this is not a match. */
const MOST_PER_SECOND = 300;
const PING_MS = 20_000;

/**
 * Hands out the online page and connects the players in a room. Plain Node.js with nothing
 * about any one host in it, so it can move.
 */
export function createGameServer(files: ReadonlyMap<string, Page>, rooms = new Rooms()): Server {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path === '/health') {
      response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok');
      return;
    }
    const file = files.get(path);
    if (!file || (request.method !== 'GET' && request.method !== 'HEAD')) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': file.type, 'content-encoding': 'gzip', 'content-length': file.body.length,
      'cache-control': file.forever ? 'public, max-age=31536000, immutable' : 'no-cache',
      'x-content-type-options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : file.body);
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const code = url.searchParams.get('code') ?? '';
    const id = url.searchParams.get('id') ?? '';
    const page = Number(url.searchParams.get('page'));
    const seat = url.searchParams.get('seat');
    if (url.pathname !== '/room' || !ROOM_CODE.test(code) || !/^[\w-]{8,64}$/.test(id) || !Number.isInteger(page)) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      connect(ws, code, id, page, seat !== null && /^\d$/.test(seat) ? Number(seat) : null);
    });
  });

  const alive = new WeakSet<WebSocket>();
  const connect = (ws: WebSocket, code: string, id: string, page: number, wanted: number | null) => {
    ws.on('error', () => ws.terminate());
    const connection = {
      send: (data: string | Uint8Array) => {
        // A phone that stopped listening must not pile up old positions here.
        if (ws.readyState === ws.OPEN && ws.bufferedAmount < 64 * 1024) ws.send(data);
      },
      close: () => ws.close(),
    };
    const member = rooms.join(code, id, page, wanted, connection);
    if (!member) {
      rooms.tell(connection, { t: 'full' });
      ws.close();
      return;
    }
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('close', () => rooms.leave(member));

    let second = 0;
    let count = 0;
    ws.on('message', (data: RawData, binary: boolean) => {
      const now = Math.floor(Date.now() / 1000);
      if (now !== second) [second, count] = [now, 0];
      if (++count > MOST_PER_SECOND) {
        ws.close();
        return;
      }
      if (binary) {
        // See forSeats in messages.ts.
        const bytes = data as Buffer;
        if (bytes.length > 1) rooms.forward(member, bytes.subarray(1), bytes[0]);
        return;
      }
      const message = parse(String(data));
      if (message?.t === 'beat') rooms.tell(connection, { t: 'beat' });
      else if (message?.t === 'signal' || message?.t === 'talk') {
        rooms.forward(member, JSON.stringify({ t: message.t, data: message.data }));
      }
    });
  };

  const timer = setInterval(() => {
    rooms.tidy();
    for (const ws of sockets.clients) {
      if (!alive.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, PING_MS);
  server.on('close', () => {
    clearInterval(timer);
    for (const ws of sockets.clients) ws.terminate();
  });
  return server;
}

function parse(text: string): ClientMessage | null {
  try {
    return JSON.parse(text) as ClientMessage | null;
  } catch {
    return null;
  }
}
