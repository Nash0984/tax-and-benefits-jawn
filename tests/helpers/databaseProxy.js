import { once } from 'node:events';
import { connect, createServer } from 'node:net';

// Sits between the application and the test database. It counts what the application
// sends, can drop every connection the way a database does when it goes to sleep, and
// can answer late the way a database does while it wakes.
export async function createDatabaseProxy(connectionString) {
  const target = new URL(connectionString);
  const open = new Set();
  const counts = { connections: 0, bytesSent: 0 };
  let wakeMs = 0;

  const server = createServer((fromApplication) => {
    counts.connections += 1;
    open.add(fromApplication);
    let toDatabase = null;
    let wakeTimer = null;
    const close = () => {
      clearTimeout(wakeTimer);
      open.delete(fromApplication);
      fromApplication.destroy();
      toDatabase?.destroy();
    };
    fromApplication.on('data', (chunk) => { counts.bytesSent += chunk.length; });
    fromApplication.pause();
    fromApplication.on('error', close);
    fromApplication.on('close', close);
    wakeTimer = setTimeout(() => {
      toDatabase = connect({ host: target.hostname, port: Number(target.port) });
      toDatabase.on('error', close);
      toDatabase.on('close', close);
      fromApplication.pipe(toDatabase);
      toDatabase.pipe(fromApplication);
    }, wakeMs);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const proxied = new URL(connectionString);
  proxied.port = String(server.address().port);
  return {
    connectionString: proxied.toString(),
    openConnections: () => open.size,
    traffic: () => ({ ...counts }),
    dropConnections: () => { for (const socket of open) socket.destroy(); },
    setWakeTime: (milliseconds) => { wakeMs = milliseconds; },
    async close() {
      const closed = once(server, 'close');
      server.close();
      for (const socket of open) socket.destroy();
      await closed;
    },
  };
}
