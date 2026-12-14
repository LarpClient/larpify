import { getSupabase, supabaseConfigured } from './supabase';

export type JamTransportStatus = 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface JamWireEnvelope {
  senderId: string;
  sentAt: number;
  payload: unknown;
}

export interface JamTransport {
  readonly mode: 'supabase' | 'relay';
  connect(
    roomCode: string,
    peerId: string,
    onMessage: (env: JamWireEnvelope) => void,
    onStatus: (status: JamTransportStatus) => void,
  ): Promise<void>;
  send(env: JamWireEnvelope): void;
  disconnect(): void;
}

/* -------------------------------------------------------------------------- */
/* Minimal zero-dependency MQTT 3.1.1 over WebSocket binary codec             */
/* -------------------------------------------------------------------------- */

const te = new TextEncoder();
const td = new TextDecoder();

function encodeVarInt(n: number): number[] {
  const out: number[] = [];
  let x = n;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function encodeUtf8(s: string): Uint8Array {
  const b = te.encode(s);
  const out = new Uint8Array(2 + b.length);
  out[0] = (b.length >> 8) & 0xff;
  out[1] = b.length & 0xff;
  out.set(b, 2);
  return out;
}

function concatBytes(parts: Array<Uint8Array | number[]>): Uint8Array<ArrayBuffer> {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(new ArrayBuffer(len));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

export function encodeMqttConnect(clientId: string, keepAliveSec = 25): Uint8Array<ArrayBuffer> {
  const proto = encodeUtf8('MQTT');
  const flags = [0x04, 0x02, (keepAliveSec >> 8) & 0xff, keepAliveSec & 0xff]; // MQTT 3.1.1, clean session
  const cid = encodeUtf8(clientId);
  const body = concatBytes([proto, flags, cid]);
  return concatBytes([[0x10], encodeVarInt(body.length), body]);
}

export function encodeMqttSubscribe(packetId: number, topic: string): Uint8Array<ArrayBuffer> {
  const t = encodeUtf8(topic);
  const body = concatBytes([[(packetId >> 8) & 0xff, packetId & 0xff], t, [0x00]]);
  return concatBytes([[0x82], encodeVarInt(body.length), body]);
}

export function encodeMqttPublish(topic: string, payload: string): Uint8Array<ArrayBuffer> {
  const t = encodeUtf8(topic);
  const p = te.encode(payload);
  const body = concatBytes([t, p]);
  return concatBytes([[0x30], encodeVarInt(body.length), body]);
}

export function encodeMqttPingReq(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new ArrayBuffer(2)).map((_, i) => (i === 0 ? 0xc0 : 0x00));
}

export interface DecodedMqttPacket {
  type: number;
  topic?: string;
  payload?: string;
}

/** Decodes one or more MQTT packets from a byte buffer, returning parsed packets and leftover bytes. */
export function decodeMqttPackets(buf: Uint8Array): { packets: DecodedMqttPacket[]; rest: Uint8Array<ArrayBuffer> } {
  const packets: DecodedMqttPacket[] = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const header = buf[offset];
    const type = (header >> 4) & 0x0f;
    let multiplier = 1;
    let remaining = 0;
    let idx = offset + 1;
    let complete = false;
    while (idx < buf.length) {
      const byte = buf[idx++];
      remaining += (byte & 0x7f) * multiplier;
      if ((byte & 0x80) === 0) {
        complete = true;
        break;
      }
      multiplier *= 128;
      if (multiplier > 128 * 128 * 128) return { packets, rest: new Uint8Array(new ArrayBuffer(0)) };
    }
    if (!complete || idx + remaining > buf.length) break;
    const bodyStart = idx;
    const bodyEnd = idx + remaining;
    if (type === 3 && remaining >= 2) {
      // PUBLISH
      const qos = (header >> 1) & 0x03;
      const tLen = (buf[bodyStart] << 8) | buf[bodyStart + 1];
      const topicStart = bodyStart + 2;
      const topicEnd = topicStart + tLen;
      if (topicEnd <= bodyEnd) {
        const topic = td.decode(buf.subarray(topicStart, topicEnd));
        const payStart = qos > 0 ? topicEnd + 2 : topicEnd;
        const payload = payStart <= bodyEnd ? td.decode(buf.subarray(payStart, bodyEnd)) : '';
        packets.push({ type, topic, payload });
      }
    } else {
      packets.push({ type });
    }
    offset = bodyEnd;
  }
  const rest = offset < buf.length ? concatBytes([buf.subarray(offset)]) : new Uint8Array(new ArrayBuffer(0));
  return { packets, rest };
}

/* -------------------------------------------------------------------------- */
/* 1. Supabase Realtime Broadcast transport (when Supabase is configured)     */
/* -------------------------------------------------------------------------- */

class SupabaseJamTransport implements JamTransport {
  readonly mode = 'supabase' as const;
  private channel: {
    send: (arg: { type: 'broadcast'; event: string; payload: JamWireEnvelope }) => Promise<unknown>;
    unsubscribe: () => Promise<unknown>;
  } | null = null;
  private peerId = '';

  async connect(
    roomCode: string,
    peerId: string,
    onMessage: (env: JamWireEnvelope) => void,
    onStatus: (status: JamTransportStatus) => void,
  ): Promise<void> {
    this.peerId = peerId;
    onStatus('connecting');
    const sb = await getSupabase();
    if (!sb) {
      onStatus('error');
      throw new Error('Supabase not configured');
    }
    const ch = sb.channel(`larpify-jam:${roomCode}`, {
      config: { broadcast: { self: false } },
    });
    this.channel = ch;
    ch.on('broadcast', { event: 'jam' }, ({ payload }) => {
      const env = payload as JamWireEnvelope | undefined;
      if (!env || env.senderId === this.peerId) return;
      onMessage(env);
    });
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          onStatus('error');
          reject(new Error('Realtime timeout'));
        }
      }, 10_000);
      ch.subscribe((st) => {
        if (st === 'SUBSCRIBED') {
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            resolve();
          }
          onStatus('connected');
        } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') {
          onStatus('reconnecting');
          if (!settled) {
            settled = true;
            window.clearTimeout(timer);
            reject(new Error(st));
          }
        } else if (st === 'CLOSED') {
          onStatus('reconnecting');
        }
      });
    });
  }

  send(env: JamWireEnvelope): void {
    void this.channel?.send({ type: 'broadcast', event: 'jam', payload: env }).catch(() => {});
  }

  disconnect(): void {
    const ch = this.channel;
    this.channel = null;
    if (ch) void ch.unsubscribe().catch(() => {});
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Zero-config MQTT-over-WSS Relay transport (no server / no API keys)     */
/* -------------------------------------------------------------------------- */

export const RELAY_ENDPOINTS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

export class RelayJamTransport implements JamTransport {
  readonly mode = 'relay' as const;
  constructor(private readonly prefix = 'larpify/jam/v1', private readonly endpoints = RELAY_ENDPOINTS) {}
  private ws: WebSocket | null = null;
  private topic = '';
  private peerId = '';
  private closed = false;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private endpointIdx = 0;
  private recvBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(0));
  private onMessage: ((env: JamWireEnvelope) => void) | null = null;
  private onStatus: ((status: JamTransportStatus) => void) | null = null;

  connect(
    roomCode: string,
    peerId: string,
    onMessage: (env: JamWireEnvelope) => void,
    onStatus: (status: JamTransportStatus) => void,
  ): Promise<void> {
    this.closed = false;
    this.peerId = peerId;
    this.topic = `${this.prefix}/${roomCode}`;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.endpointIdx = 0;
    onStatus('connecting');
    return this.openSocket(true);
  }

  private openSocket(initial: boolean): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (this.closed) return resolve();
      const url = this.endpoints[this.endpointIdx % this.endpoints.length];
      let subscribed = false;
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url, 'mqtt');
      } catch (err) {
        if (initial) reject(err);
        return;
      }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.recvBuf = new Uint8Array(0);

      const failTimer = window.setTimeout(() => {
        if (!settled) {
          try { ws.close(); } catch { /* ignore */ }
        }
      }, 7000);

      ws.onopen = () => {
        if (this.closed) {
          ws.close();
          return;
        }
        const cid = `larp_${this.peerId.slice(0, 12)}_${Math.random().toString(36).slice(2, 6)}`;
        ws.send(encodeMqttConnect(cid, 25));
      };

      ws.onmessage = (ev) => {
        const chunk = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : null;
        if (!chunk) return;
        const merged = concatBytes([this.recvBuf, chunk]);
        const { packets, rest } = decodeMqttPackets(merged);
        this.recvBuf = rest;

        for (const pkt of packets) {
          if (pkt.type === 2) {
            // CONNACK → subscribe to room topic
            ws.send(encodeMqttSubscribe(1, this.topic));
          } else if (pkt.type === 9) {
            // SUBACK → ready!
            subscribed = true;
            window.clearTimeout(failTimer);
            if (!settled) {
              settled = true;
              resolve();
            }
            this.onStatus?.('connected');
            this.startPing();
          } else if (pkt.type === 3 && pkt.payload) {
            try {
              const env = JSON.parse(pkt.payload) as JamWireEnvelope;
              if (env && env.senderId !== this.peerId) {
                this.onMessage?.(env);
              }
            } catch { /* ignore malformed */ }
          }
        }
      };

      ws.onerror = () => {
        // Handled in onclose
      };

      ws.onclose = () => {
        window.clearTimeout(failTimer);
        this.stopPing();
        if (this.closed) return;
        if (!settled && initial && this.endpointIdx + 1 < this.endpoints.length) {
          this.endpointIdx++;
          void this.openSocket(true).then(resolve, reject);
          return;
        }
        if (!settled && initial) {
          settled = true;
          this.onStatus?.('error');
          reject(new Error('Could not connect to Jam relay'));
          return;
        }
        this.onStatus?.('reconnecting');
        // Stay on a server that worked, or the two ends drift apart and stop hearing each other.
        if (!subscribed) this.endpointIdx = (this.endpointIdx + 1) % this.endpoints.length;
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          void this.openSocket(false);
        }, 2500);
      };
    });
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(encodeMqttPingReq());
      }
    }, 18_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(env: JamWireEnvelope): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(encodeMqttPublish(this.topic, JSON.stringify(env)));
    } catch { /* ignore */ }
  }

  disconnect(): void {
    this.closed = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
  }
}

/** Both relay servers at once, so two devices meet as long as they share either one. */
export class DualRelayTransport implements JamTransport {
  readonly mode = 'relay' as const;
  private links = RELAY_ENDPOINTS.map((url) => new RelayJamTransport('larpify/jam/v1', [url]));
  private up = new Set<RelayJamTransport>();
  private seen = new Set<string>();
  private retries: number[] = [];
  private closed = false;

  connect(
    roomCode: string,
    peerId: string,
    onMessage: (env: JamWireEnvelope) => void,
    onStatus: (status: JamTransportStatus) => void,
  ): Promise<void> {
    this.closed = false;
    onStatus('connecting');
    // Each message arrives once per server both ends share.
    const receive = (env: JamWireEnvelope) => {
      const key = JSON.stringify(env);
      if (this.seen.has(key)) return;
      this.seen.add(key);
      if (this.seen.size > 500) this.seen.delete(this.seen.values().next().value!);
      onMessage(env);
    };
    return new Promise((resolve, reject) => {
      let failed = 0;
      const open = (link: RelayJamTransport, first: boolean) => {
        void link
          .connect(roomCode, peerId, receive, (status) => {
            if (status === 'connected') {
              const wasDown = !this.up.size;
              this.up.add(link);
              if (wasDown) onStatus('connected');
            } else if (status === 'reconnecting') {
              this.up.delete(link);
              if (!this.up.size) onStatus(status);
            }
          })
          .then(resolve, (err) => {
            if (first && ++failed === this.links.length) {
              onStatus('error');
              reject(err);
            } else if (!this.closed) {
              this.retries.push(window.setTimeout(() => open(link, false), 15_000));
            }
          });
      };
      this.links.forEach((link) => open(link, true));
    });
  }

  send(env: JamWireEnvelope): void {
    this.links.forEach((link) => link.send(env));
  }

  disconnect(): void {
    this.closed = true;
    this.retries.forEach((t) => window.clearTimeout(t));
    this.retries = [];
    this.up.clear();
    this.links.forEach((link) => link.disconnect());
  }
}

export function createJamTransport(): JamTransport {
  return supabaseConfigured() ? new SupabaseJamTransport() : new DualRelayTransport();
}
