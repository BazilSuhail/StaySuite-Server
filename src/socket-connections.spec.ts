import { SocketConnections } from './socket-connections';

describe('SocketConnections', () => {
  it('keeps several sockets for one user', () => {
    const conns = new SocketConnections();
    conns.add('u1', 's1');
    conns.add('u1', 's2');
    expect(conns.socketIdsFor('u1').sort()).toEqual(['s1', 's2']);
  });

  it('removes only the closed socket and drops the user when empty', () => {
    const conns = new SocketConnections();
    conns.add('u1', 's1');
    conns.add('u1', 's2');
    conns.remove('u1', 's1');
    expect(conns.socketIdsFor('u1')).toEqual(['s2']);
    conns.remove('u1', 's2');
    expect(conns.socketIdsFor('u1')).toEqual([]);
  });

  it('ignores removing an unknown user or socket', () => {
    const conns = new SocketConnections();
    expect(() => conns.remove('nobody', 's9')).not.toThrow();
    expect(conns.socketIdsFor('nobody')).toEqual([]);
  });
});
