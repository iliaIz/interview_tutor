import net from 'net';

/**
 * Spec 80 §5.3: single framed-socket transport shared by JvmDaemonClient and
 * SandboxDaemonLifecycle (no parallel second socket client).
 */
export async function sendDaemonRequest(
  host: string,
  port: number,
  payloadJson: string,
  timeoutMs = 4000
): Promise<string> {
  return new Promise((resolve, reject) => {
    let isDone = false;
    const client = net.connect({ host, port });

    const timer = setTimeout(() => {
      if (!isDone) {
        isDone = true;
        client.destroy();
        reject(new Error(`Daemon timeout (${timeoutMs}ms)`));
      }
    }, timeoutMs);

    client.on('connect', () => {
      const payloadBuf = Buffer.from(payloadJson, 'utf-8');
      const header = Buffer.alloc(4);
      header.writeInt32BE(payloadBuf.length, 0);
      client.write(header);
      client.write(payloadBuf);
    });

    let responseBuffer = Buffer.alloc(0);
    let expectedLength = -1;

    client.on('data', (chunk) => {
      responseBuffer = Buffer.concat([responseBuffer, chunk]);
      if (expectedLength === -1 && responseBuffer.length >= 4) {
        expectedLength = responseBuffer.readInt32BE(0);
      }
      if (expectedLength !== -1 && responseBuffer.length >= 4 + expectedLength) {
        if (!isDone) {
          isDone = true;
          clearTimeout(timer);
          const body = responseBuffer.subarray(4, 4 + expectedLength).toString('utf-8');
          client.destroy();
          resolve(body);
        }
      }
    });

    client.on('error', (err) => {
      if (!isDone) {
        isDone = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

export async function probeTcpPort(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    let isDone = false;
    const client = net.connect({ host, port }, () => {
      if (!isDone) {
        isDone = true;
        client.destroy();
        resolve(true);
      }
    });
    client.setTimeout(timeoutMs, () => {
      if (!isDone) {
        isDone = true;
        client.destroy();
        resolve(false);
      }
    });
    client.on('error', () => {
      if (!isDone) {
        isDone = true;
        client.destroy();
        resolve(false);
      }
    });
  });
}
