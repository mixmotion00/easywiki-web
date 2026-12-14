import { readFile } from 'node:fs/promises';
import { hasCode } from './errors.js';

export const defaultLocalPort = 3210;

export async function readLocalPort(config: URL): Promise<number> {
  let source: string;
  try {
    source = await readFile(config, 'utf8');
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return defaultLocalPort;
    throw error;
  }
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error('easywiki.config.json must contain valid JSON, for example {"port": 3210}.', { cause: error });
  }
  if (!data || typeof data !== 'object' || Object.keys(data).length !== 1 || !('port' in data) ||
      typeof data.port !== 'number' || !Number.isInteger(data.port) || data.port < 1 || data.port > 65535) {
    throw new Error('Set "port" to an integer from 1 to 65535 in easywiki.config.json.');
  }
  return data.port;
}
