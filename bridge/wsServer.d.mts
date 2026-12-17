export interface LoopbackClient {
  send(data: string | Record<string, unknown>): void;
}

export interface LoopbackServer {
  listen(callback?: (port: number) => void): LoopbackServer;
  broadcast(data: string | Record<string, unknown>): void;
  close(cb?: () => void): void;
  getClientCount(): number;
  on(event: 'message', listener: (rawMsg: string, client: LoopbackClient) => void): LoopbackServer;
  on(event: 'connection' | 'disconnect', listener: (client: LoopbackClient) => void): LoopbackServer;
  emit(event: string, ...args: unknown[]): boolean;
}

export function createLoopbackServer(port?: number): LoopbackServer;
