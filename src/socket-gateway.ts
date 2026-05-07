import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { SocketConnections } from './socket-connections';

type OriginEnv = { FRONTEND_URL?: string; LOCAL_FRONTEND_URL?: string };

// Read at connection time only: main.ts loads dotenv after this module is imported.
export function allowedSocketOrigins(env: OriginEnv = process.env): string[] {
  const origins = [env.FRONTEND_URL, env.LOCAL_FRONTEND_URL].filter(
    (o): o is string => !!o,
  );
  return origins.length ? origins : ['http://localhost:5173']; // same fallback as main.ts
}

// No Origin header (React Native app, server-to-server) is allowed; unlisted browser origins are refused.
export function isAllowedSocketOrigin(
  origin: string | undefined,
  env: OriginEnv = process.env,
): boolean {
  return !origin || allowedSocketOrigins(env).includes(origin);
}

// Single instance is provided by SocketModule so every service shares one connection map.
@WebSocketGateway({
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, isAllowedSocketOrigin(origin)),
    methods: ['GET', 'POST'],
    credentials: false,
  },
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private connections = new SocketConnections(); // userId -> socket ids
  private sessions = new Map<
    string,
    { userId: string; expMs: number; socket: Socket }
  >(); // socket id -> token expiry

  constructor(private readonly jwtService: JwtService) {}

  // The client sends its JWT in handshake auth; the user id comes from the token, never from the client.
  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token;
    try {
      const payload: any = this.jwtService.verify(token, {
        secret: process.env.JWT_SECRET,
      });
      if (typeof payload.exp !== 'number')
        throw new Error('token has no expiry');
      const userId = String(payload.id);
      this.sessions.set(client.id, {
        userId,
        expMs: payload.exp * 1000,
        socket: client,
      });
      this.connections.add(userId, client.id);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;
    this.connections.remove(session.userId, client.id);
    this.sessions.delete(client.id);
  }

  sendMessageToUser(userId: string, message: object) {
    const now = Date.now();
    for (const socketId of this.connections.socketIdsFor(String(userId))) {
      const session = this.sessions.get(socketId);
      if (!session || session.expMs <= now) {
        // Expired token: stop private notifications and close the socket.
        session?.socket.disconnect(true);
        this.sessions.delete(socketId);
        this.connections.remove(String(userId), socketId);
        continue;
      }
      this.server.to(socketId).emit('notification', message);
    }
  }
}
