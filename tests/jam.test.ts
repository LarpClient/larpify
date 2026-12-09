import { describe, expect, it } from 'vitest';
import {
  decodeMqttPackets,
  encodeMqttConnect,
  encodeMqttPublish,
  encodeMqttSubscribe,
} from '../src/services/jamTransport';
import { buildLocalSearchQuery, generateJamCode, normalizeJamCode } from '../src/stores/jam';

describe('Jam room code helpers', () => {
  it('generates LARP-XXXX codes', () => {
    expect(generateJamCode()).toMatch(/^LARP-\d{4}$/);
  });

  it('normalizes short digits, lowercase, and missing dashes', () => {
    expect(normalizeJamCode('4829')).toBe('LARP-4829');
    expect(normalizeJamCode('larp-4829')).toBe('LARP-4829');
    expect(normalizeJamCode('larp4829')).toBe('LARP-4829');
    expect(normalizeJamCode('  ')).toBe('');
  });
});

describe('Jam MQTT 3.1.1 wire codec', () => {
  it('encodes and decodes PUBLISH packets including UTF-8 payloads and chunked frames', () => {
    const topic = 'larpify/jam/v1/LARP-4829';
    const payload = JSON.stringify({ senderId: 'p1', sentAt: 123456, payload: { title: 'Łódź — śćź' } });
    const pkt1 = encodeMqttPublish(topic, payload);
    const pkt2 = encodeMqttPublish(topic, '{"ok":true}');

    // Combine two packets and split mid-packet to test framing resilience.
    const combined = new Uint8Array(pkt1.length + pkt2.length);
    combined.set(pkt1, 0);
    combined.set(pkt2, pkt1.length);

    const cut = pkt1.length + 5;
    const first = decodeMqttPackets(combined.slice(0, cut));
    expect(first.packets).toHaveLength(1);
    expect(first.packets[0]).toEqual({ type: 3, topic, payload });
    expect(first.rest.length).toBe(5);

    const tail = new Uint8Array(first.rest.length + (combined.length - cut));
    tail.set(first.rest, 0);
    tail.set(combined.slice(cut), first.rest.length);
    const second = decodeMqttPackets(tail);
    expect(second.packets).toHaveLength(1);
    expect(second.packets[0]).toEqual({ type: 3, topic, payload: '{"ok":true}' });
    expect(second.rest.length).toBe(0);
  });

  it('produces valid CONNECT and SUBSCRIBE packet types', () => {
    const conn = encodeMqttConnect('larp_test_1', 25);
    expect(conn[0]).toBe(0x10);
    const sub = encodeMqttSubscribe(1, 'larpify/jam/v1/LARP-1234');
    expect(sub[0]).toBe(0x82);
  });

  it('cleans local file titles and ignores Unknown Artist for YouTube matching', () => {
    expect(
      buildLocalSearchQuery({
        id: 'loc-1',
        provider: 'local',
        externalId: 'loc-1',
        title: '03 - Carbonara.flac',
        artists: [{ id: 'a1', name: 'Taco Hemingway' }],
        source: { kind: 'local', path: 'C:/Music/03 - Carbonara.flac' },
      }),
    ).toBe('Taco Hemingway Carbonara');
    expect(
      buildLocalSearchQuery({
        id: 'loc-2',
        provider: 'local',
        externalId: 'loc-2',
        title: 'Black Kray - Iced Out Castles.mp3',
        artists: [{ id: 'a2', name: 'Unknown Artist' }],
        source: { kind: 'local', path: 'C:/Music/x.mp3' },
      }),
    ).toBe('Black Kray - Iced Out Castles');
  });
});
