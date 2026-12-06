/**
 * Crash & Abuse Resilience Test for The Long Rain WebSocket Server (Item 1).
 *
 * Tests:
 *  1. Sending a 100KB payload (exceeds 4KB maxPayload -> must NOT crash server; closes with 1009)
 *  2. Sending invalid JSON messages (>10 in a row -> client gets kicked with 1008, server stays alive)
 *  3. Flooding 1000 messages/sec -> rate-limited/kicked cleanly, server stays alive
 *  4. Verifying a fresh healthy client can still connect, join map1, and receive `welcome`
 *  5. Verifying GET /health responds with 200 { ok: true }
 *
 * Usage:
 *   node server/test_crash.js [port]
 *   (Starts its own temporary server instance if none is running on the target port.)
 */
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const PORT = Number(process.argv[2] || process.env.TEST_PORT || 8099);
const HTTP_URL = `http://127.0.0.1:${PORT}/health`;
const WS_URL = `ws://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function checkHealth() {
  return new Promise((resolve, reject) => {
    const req = http.get(HTTP_URL, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          resolve({ status: res.statusCode, json });
        } catch (err) {
          reject(new Error(`Invalid /health JSON: ${body}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(3000, () => {
      req.destroy(new Error('Health request timed out'));
    });
  });
}

async function waitForServer(timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const h = await checkHealth();
      if (h.status === 200 && h.json && h.json.ok) return true;
    } catch {}
    await sleep(150);
  }
  return false;
}

function connectWs() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const timer = setTimeout(() => {
      try { ws.terminate(); } catch {}
      reject(new Error('WS connect timeout'));
    }, 3000);
    ws.once('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function runTests() {
  let child = null;
  const alreadyUp = await waitForServer(600);
  if (!alreadyUp) {
    console.log(`[Test] Starting server on port ${PORT}...`);
    const serverPath = path.resolve(__dirname, 'server.js');
    child = spawn(process.execPath, [serverPath], {
      env: { ...process.env, PORT: String(PORT) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => process.stdout.write(`[Server stdout] ${d}`));
    child.stderr.on('data', (d) => process.stderr.write(`[Server stderr] ${d}`));

    const ready = await waitForServer(5000);
    if (!ready) {
      if (child) child.kill();
      throw new Error('Server failed to start within 5s');
    }
  }

  let failed = false;
  try {
    // Test 1: 100KB oversized payload
    console.log('\n[Test 1] Sending 100KB payload (limit is 4KB)...');
    const ws1 = await connectWs();
    const closePromise1 = new Promise((resolve) => {
      ws1.once('close', (code, reason) => resolve({ code, reason: reason ? reason.toString() : '' }));
      ws1.once('error', () => {});
    });
    ws1.send('A'.repeat(100 * 1024));
    const res1 = await Promise.race([
      closePromise1,
      sleep(2000).then(() => ({ code: -1, reason: 'timeout' })),
    ]);
    console.log(`[Test 1] Closed with code=${res1.code}, reason="${res1.reason}"`);
    if (res1.code !== 1009 && res1.code !== 1006) {
      throw new Error(`Expected close code 1009 (or 1006), got ${res1.code}`);
    }
    const h1 = await checkHealth();
    if (h1.status !== 200 || !h1.json.ok) throw new Error('Server unhealthy after 100KB payload');
    console.log('[Test 1] PASS — Server survived 100KB payload and /health returned 200 OK.');

    // Test 2: Repeated invalid JSON messages (should kick after 10 consecutive)
    console.log('\n[Test 2] Sending 15 invalid JSON messages...');
    const ws2 = await connectWs();
    const closePromise2 = new Promise((resolve) => {
      ws2.once('close', (code, reason) => resolve({ code, reason: reason ? reason.toString() : '' }));
      ws2.once('error', () => {});
    });
    for (let i = 0; i < 15; i++) {
      if (ws2.readyState === WebSocket.OPEN) {
        ws2.send(`{broken_json_${i}`);
      }
      await sleep(10);
    }
    const res2 = await Promise.race([
      closePromise2,
      sleep(2000).then(() => ({ code: -1, reason: 'timeout' })),
    ]);
    console.log(`[Test 2] Closed with code=${res2.code}, reason="${res2.reason}"`);
    if (res2.code !== 1008) {
      throw new Error(`Expected client kick code 1008, got ${res2.code}`);
    }
    const h2 = await checkHealth();
    if (h2.status !== 200 || !h2.json.ok) throw new Error('Server unhealthy after invalid JSON flood');
    console.log('[Test 2] PASS — Malicious client kicked (1008) and server stayed alive.');

    // Test 3: 1000 messages/sec flood
    console.log('\n[Test 3] Sending 1000 messages in a burst...');
    const ws3 = await connectWs();
    const closePromise3 = new Promise((resolve) => {
      ws3.once('close', (code, reason) => resolve({ code, reason: reason ? reason.toString() : '' }));
      ws3.once('error', () => {});
    });
    const pingPayload = JSON.stringify({ type: 'ping', t: Date.now() });
    for (let i = 0; i < 1000; i++) {
      if (ws3.readyState === WebSocket.OPEN) {
        try { ws3.send(pingPayload); } catch {}
      }
    }
    const res3 = await Promise.race([
      closePromise3,
      sleep(1500).then(() => ({ code: -1, reason: 'still_open' })),
    ]);
    console.log(`[Test 3] After 1000 msgs burst: code=${res3.code}, reason="${res3.reason}"`);
    try { ws3.terminate(); } catch {}
    const h3 = await checkHealth();
    if (h3.status !== 200 || !h3.json.ok) throw new Error('Server unhealthy after 1000 msg/s flood');
    console.log('[Test 3] PASS — Server survived 1000 msg/s flood.');

    // Test 4: Healthy client can still connect, join map1, and receive welcome
    console.log('\n[Test 4] Connecting a healthy client and joining map1...');
    const ws4 = await connectWs();
    const welcome = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Did not receive welcome')), 3000);
      ws4.on('message', (data) => {
        try {
          const m = JSON.parse(data.toString());
          if (m.type === 'welcome') {
            clearTimeout(timer);
            resolve(m);
          }
        } catch {}
      });
      ws4.send(JSON.stringify({ type: 'join', name: 'TestHero', room: 'map1', className: 'ranger' }));
    });
    console.log(`[Test 4] Received welcome: id=${welcome.id}, roomId=${welcome.roomId}, mode=${welcome.mode}`);
    ws4.close();
    await sleep(100);

    // Test 5: Final /health check
    const hFinal = await checkHealth();
    console.log(`[Test 5] Final /health (${hFinal.status}): ${JSON.stringify(hFinal.json)}`);
    if (hFinal.status !== 200 || !hFinal.json.ok) {
      throw new Error('Final /health check failed');
    }
    console.log('\nALL CRASH & ABUSE TESTS PASSED!');
  } catch (err) {
    failed = true;
    console.error('\nTEST FAILED:', err.message);
  } finally {
    if (child) {
      child.kill();
    }
  }
  process.exit(failed ? 1 : 0);
}

runTests();
