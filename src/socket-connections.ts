// Tracks every open socket per user so one user can have several tabs connected at once.
export class SocketConnections {
  private byUser = new Map<string, Set<string>>(); // userId -> socket ids

  add(userId: string, socketId: string): void {
    const sockets = this.byUser.get(userId) ?? new Set<string>();
    sockets.add(socketId);
    this.byUser.set(userId, sockets);
  }

  remove(userId: string, socketId: string): void {
    const sockets = this.byUser.get(userId);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size === 0) this.byUser.delete(userId);
  }

  // Returns a copy so callers can remove sockets while iterating.
  socketIdsFor(userId: string): string[] {
    return [...(this.byUser.get(userId) ?? [])];
  }
}
