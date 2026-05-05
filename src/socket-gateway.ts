import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';

// Single instance is provided by SocketModule so every service shares one connection map.
@WebSocketGateway({
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
})
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private connectedUsers: Map<string, string> = new Map(); // userId -> socket id

  constructor(private readonly jwtService: JwtService) {}

  // The client sends its JWT in handshake auth; the user id comes from the token, never from the client.
  handleConnection(client: Socket) {
    const token = client.handshake.auth?.token;
    try {
      const payload: any = this.jwtService.verify(token, { secret: process.env.JWT_SECRET });
      this.connectedUsers.set(String(payload.id), client.id);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    for (const [userId, socketId] of this.connectedUsers.entries()) {
      if (socketId === client.id) {
        this.connectedUsers.delete(userId);
        break;
      }
    }
  }

  sendMessageToUser(userId: string, message: object) {
    const socketId = this.connectedUsers.get(String(userId));
    if (socketId) {
      this.server.to(socketId).emit('notification', message);
    }
  }
}
