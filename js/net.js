/* Online rooms with no server of our own. Browsers in a room exchange messages through free
   public MQTT relays. Messages are encrypted with a key made from the room code.
   Everything is sent through every relay that is up, and duplicates are dropped. */
(function () {
  const RELAYS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt'
  ];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const randomId = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

  function newCode() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 symbols, no 0/O/1/I
    return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => letters[b % 32]).join('');
  }

  // onMsg(message) gets everyone else's messages. onStatus(n) gets the number of live relays.
  async function join(code, me, onMsg, onStatus) {
    const key = await crypto.subtle.importKey('raw', await sha('dd-key-' + code), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const topic = 'delta-dynasty/1/' + Array.from((await sha('dd-topic-' + code)).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
    const seen = new Set();
    let closed = false;
    const live = new Set();

    async function receive(bytes) {
      let m;
      try {
        const b = new Uint8Array(bytes);
        m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12))));
      } catch (e) { return; } // not from this room
      if (closed || !m || m.from === me || seen.has(m.id)) return;
      seen.add(m.id);
      if (seen.size > 3000) seen.delete(seen.values().next().value);
      onMsg(m);
    }

    const clients = RELAYS.map(url => {
      const c = mqtt.connect(url, { clientId: 'dd' + randomId(10), clean: true, connectTimeout: 10000, reconnectPeriod: 4000, keepalive: 30 });
      c.on('connect', () => c.subscribe(topic, { qos: 1 }, err => { if (!err && !closed) { live.add(url); onStatus(live.size); } }));
      c.on('close', () => { if (live.delete(url) && !closed) onStatus(live.size); });
      c.on('error', () => {});
      c.on('message', (_, payload) => receive(payload));
      return c;
    });

    return {
      async send(msg) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
          enc.encode(JSON.stringify(Object.assign({ from: me, id: randomId(8) }, msg)))));
        const out = new Uint8Array(12 + body.length);
        out.set(iv); out.set(body, 12);
        clients.forEach(c => { if (c.connected) c.publish(topic, out, { qos: 1 }); });
      },
      close() { closed = true; clients.forEach(c => c.end(true)); }
    };
  }

  window.DDNet = { join, newCode, randomId };
})();
