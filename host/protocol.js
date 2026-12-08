// Protocolo do Native Messaging: cada mensagem é um JSON em UTF-8 precedido
// do tamanho em 32 bits, na ordem de bytes nativa da máquina.

import { endianness } from 'node:os';
import { MAX_INCOMING_BYTES, MAX_OUTGOING_BYTES } from './constants.js';

const LE = endianness() === 'LE';

export function encodeMessage(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  if (body.length > MAX_OUTGOING_BYTES) {
    throw new Error(`mensagem de ${body.length} bytes passa do limite de ${MAX_OUTGOING_BYTES}`);
  }
  const header = Buffer.alloc(4);
  LE ? header.writeUInt32LE(body.length) : header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}

// Acumula pedaços de stdin e chama onMessage para cada mensagem completa.
export function createDecoder(onMessage, onError) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const size = LE ? buffer.readUInt32LE(0) : buffer.readUInt32BE(0);
      if (size > MAX_INCOMING_BYTES) {
        buffer = Buffer.alloc(0);
        onError(new Error('mensagem recebida grande demais'));
        return;
      }
      if (buffer.length < 4 + size) return;
      const body = buffer.subarray(4, 4 + size);
      buffer = buffer.subarray(4 + size);
      let parsed;
      try {
        parsed = JSON.parse(body.toString('utf8'));
      } catch (err) {
        onError(err);
        continue;
      }
      onMessage(parsed);
    }
  };
}
