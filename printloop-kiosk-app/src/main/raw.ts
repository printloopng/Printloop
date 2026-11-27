import net from 'net';

export interface RawJobOptions {
  mimeType: string;
  jobName: string;
  copies?: number;
  sided?: 'single' | 'double';
  color?: 'bw' | 'color';
  paper?: string;
}

const DEFAULT_PORT = 9100;
const UEL = '\x1B%-12345X';

export function isRawUri(uri: string): boolean {
  return /^(socket|tcp):\/\//i.test(uri);
}

function target(uri: string): { host: string; port: number } {
  const url = new URL(uri);
  if (!url.hostname) throw new Error('Printer address needs a host, e.g. socket://192.168.1.50:9100');
  return { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || DEFAULT_PORT };
}

function wrapWithPjl(data: Buffer, opts: RawJobOptions): Buffer {
  const name = opts.jobName.replace(/[^\x20-\x7E]|"/g, '').slice(0, 80);
  const lines = [`@PJL JOB NAME="${name}"`];
  if (opts.copies && opts.copies > 1) lines.push(`@PJL SET COPIES=${Math.floor(opts.copies)}`);
  if (opts.sided) lines.push(`@PJL SET DUPLEX=${opts.sided === 'double' ? 'ON' : 'OFF'}`);
  if (opts.sided === 'double') lines.push('@PJL SET BINDING=LONGEDGE');
  if (opts.color) lines.push(`@PJL SET RENDERMODE=${opts.color === 'color' ? 'COLOR' : 'GRAYSCALE'}`);
  if (opts.paper) lines.push(`@PJL SET PAPER=${opts.paper.toUpperCase().replace(/[^A-Z0-9]/g, '')}`);
  lines.push('@PJL ENTER LANGUAGE=PDF');
  return Buffer.concat([
    Buffer.from(`${UEL}${lines.join('\r\n')}\r\n`, 'ascii'),
    data,
    Buffer.from(`${UEL}@PJL EOJ\r\n${UEL}`, 'ascii'),
  ]);
}

function connect(uri: string, payload: Buffer | null, timeoutMs: number): Promise<void> {
  const { host, port } = target(uri);
  return new Promise((resolve, reject) => {
    let sent = false;
    const socket = net.connect({ host, port }, () => {
      if (payload) socket.end(payload);
      else socket.end();
    });
    socket.setTimeout(timeoutMs);
    socket.on('finish', () => {
      sent = true;
    });
    socket.on('data', () => undefined);
    socket.on('timeout', () => {
      socket.destroy();
      if (sent) resolve();
      else reject(new Error(`Printer ${host}:${port} did not respond within ${timeoutMs / 1000}s`));
    });
    socket.on('error', reject);
    socket.on('close', () => {
      if (sent) resolve();
      else reject(new Error(`Printer ${host}:${port} closed the connection before the job was sent`));
    });
  });
}

export function probeRaw(uri: string): Promise<void> {
  return connect(uri, null, 5_000);
}

export async function printRaw(uri: string, data: Buffer, opts: RawJobOptions): Promise<{ jobId: string }> {
  if (opts.mimeType !== 'application/pdf') {
    throw new Error(`Raw TCP printing only sends PDF, not ${opts.mimeType}. Use an ipp:// address for this printer.`);
  }
  await connect(uri, wrapWithPjl(data, opts), 120_000);
  return { jobId: `raw-${Date.now()}` };
}
