import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/** WEBSOCKET_EVENTS.md, Limits: payloads larger than 16 KB are refused by Socket.IO itself. */
export const MAX_SOCKET_PAYLOAD_BYTES = 16 * 1024;

/**
 * Socket.IO server options from configuration, which gateway decorators cannot read. CORS
 * mirrors HTTP: credentials only from `CORS_ORIGINS` (the handshake also refuses any other
 * `Origin`). Single instance, no adapter (D-008).
 */
export class RealtimeIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly corsOrigins: readonly string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    const merged: Partial<ServerOptions> = {
      ...options,
      path: '/socket.io',
      serveClient: false,
      maxHttpBufferSize: MAX_SOCKET_PAYLOAD_BYTES,
      cors: { origin: [...this.corsOrigins], credentials: true },
    };
    return super.createIOServer(port, merged as ServerOptions) as Server;
  }
}
