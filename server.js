const http = require('http');
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');

const PORT = +process.env.PORT || 3000;
const OLLAMA = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const COMFY = process.env.COMFY_URL || 'http://127.0.0.1:8188';
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const hits = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const send = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
};

const writeNdjson = (res, content) => {
  if (content) res.write(`${JSON.stringify({ message: { content } })}\n`);
};

const clamp = (val, min, max, fallback) => {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const getJSON = async (url, opt) => {
  const r = await fetch(url, opt);
  if (!r.ok) {
    throw Error(`${url} returned ${r.status}: ${(await r.text()).slice(0, 300)}`);
  }
  return r.json();
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 6e6) {
        reject(Error('Request too large (max 6 MB)'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Error('Invalid JSON'));
      }
    });
  });

/** Rejects loopback, private, link-local, and reserved IPv4/IPv6 addresses to block SSRF. */
function isPrivateIP(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('::ffff:')) return isPrivateIP(lower.slice(7));
    return (
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('ff')
    );
  }
  return true;
}

/** Validates a public HTTP/HTTPS URL and ensures DNS resolves only to public IPs. */
async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw Error('Invalid URL format');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Error('Only http and https URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw Error('Credentials in URL are not allowed');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIP(host)) throw Error('Private or local addresses are blocked');
    return parsed;
  }

  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw Error('Local hostnames are blocked');
  }

  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIP(r.address))) {
    throw Error('Target resolved to a private or unreachable IP');
  }
  return parsed;
}

/** Fetches a public webpage and extracts clean plain text for chat grounding. */
async function fetchUrlContext(req, res) {
  const { url } = await readBody(req);
  if (typeof url !== 'string' || !url.trim() || url.length > 2000) {
    return send(res, 400, { error: 'Provide a valid URL' });
  }

  let current = await assertSafePublicUrl(url.trim());
  let response;
  for (let hop = 0; hop < 3; hop++) {
    response = await fetch(current.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
      headers: { 'User-Agent': 'DATA-BOT-Studio/3.0' },
    });
    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) break;
      current = await assertSafePublicUrl(new URL(loc, current).toString());
      continue;
    }
    break;
  }

  if (!response.ok) {
    return send(res, 502, { error: `Remote site returned HTTP ${response.status}` });
  }

  const html = (await response.text()).slice(0, 500000);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch ? titleMatch[1] : current.hostname).replace(/\s+/g, ' ').trim();

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 12000);

  send(res, 200, { url: current.toString(), title, text, length: text.length });
}

/** Reads an SSE response stream and forwards extracted text deltas as NDJSON. */
async function pipeSSE(upstream, res, extractText) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of upstream.body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload);
        writeNdjson(res, extractText(json));
      } catch {
        // Ignore partial or non-JSON SSE control events
      }
    }
  }
  res.end();
}

/** Streams Gemini, OpenAI, Anthropic, or local Ollama chat completions as unified NDJSON. */
async function chat(req, res) {
  const { provider = 'ollama', model, apiKey = '', messages, options = {} } = await readBody(req);
  const validMessages =
    Array.isArray(messages) &&
    messages.every(
      (m) =>
        m &&
        ['system', 'user', 'assistant'].includes(m.role) &&
        typeof m.content === 'string'
    );

  if (typeof model !== 'string' || !model.trim() || !validMessages) {
    return send(res, 400, { error: 'Invalid chat request' });
  }

  const temperature = clamp(options.temperature, 0, 2, 0.7);
  const numCtx = clamp(options.num_ctx, 1024, 65536, 8192);
  const stop = new AbortController();
  res.on('close', () => stop.abort());

  if (provider === 'ollama') {
    const formatted = messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(Array.isArray(m.images) && m.images.length ? { images: m.images.map((i) => i.data) } : {}),
    }));
    const r = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      signal: stop.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: formatted, stream: true, options: { num_ctx: numCtx, temperature } }),
    });
    if (!r.ok) return send(res, 502, { error: (await r.text()).slice(0, 300) });
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
    for await (const chunk of r.body) res.write(chunk);
    return res.end();
  }

  const sysMsg = messages.find((m) => m.role === 'system')?.content || '';
  const chatMsgs = messages.filter((m) => m.role !== 'system');

  if (provider === 'gemini') {
    const key = (apiKey || process.env.GEMINI_API_KEY || '').trim();
    if (!key) return send(res, 400, { error: 'Enter your Gemini API key in Setup / Providers.' });
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
    const contents = chatMsgs.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [
        { text: m.content },
        ...(Array.isArray(m.images)
          ? m.images.map((img) => ({ inline_data: { mime_type: img.mime, data: img.data } }))
          : []),
      ],
    }));
    const r = await fetch(url, {
      method: 'POST',
      signal: stop.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(sysMsg ? { systemInstruction: { parts: [{ text: sysMsg }] } } : {}),
        contents,
        generationConfig: { temperature },
      }),
    });
    if (!r.ok) return send(res, 502, { error: (await r.text()).slice(0, 350) });
    return pipeSSE(r, res, (j) => j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '');
  }

  if (provider === 'openai') {
    const key = (apiKey || process.env.OPENAI_API_KEY || '').trim();
    if (!key) return send(res, 400, { error: 'Enter your OpenAI API key in Setup / Providers.' });
    const formatted = messages.map((m) => {
      if (!Array.isArray(m.images) || !m.images.length) return { role: m.role, content: m.content };
      return {
        role: m.role,
        content: [
          { type: 'text', text: m.content },
          ...m.images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:${img.mime};base64,${img.data}` },
          })),
        ],
      };
    });
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      signal: stop.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: formatted, temperature, stream: true }),
    });
    if (!r.ok) return send(res, 502, { error: (await r.text()).slice(0, 350) });
    return pipeSSE(r, res, (j) => j.choices?.[0]?.delta?.content || '');
  }

  if (provider === 'anthropic') {
    const key = (apiKey || process.env.ANTHROPIC_API_KEY || '').trim();
    if (!key) return send(res, 400, { error: 'Enter your Anthropic (Claude) API key in Setup / Providers.' });
    const formatted = chatMsgs.map((m) => {
      if (!Array.isArray(m.images) || !m.images.length) return { role: m.role, content: m.content };
      return {
        role: m.role,
        content: [
          ...m.images.map((img) => ({
            type: 'image',
            source: { type: 'base64', media_type: img.mime, data: img.data },
          })),
          { type: 'text', text: m.content },
        ],
      };
    });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: stop.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        ...(sysMsg ? { system: sysMsg } : {}),
        messages: formatted,
        max_tokens: 4096,
        temperature,
        stream: true,
      }),
    });
    if (!r.ok) return send(res, 502, { error: (await r.text()).slice(0, 350) });
    return pipeSSE(r, res, (j) => (j.type === 'content_block_delta' ? j.delta?.text || '' : ''));
  }

  return send(res, 400, { error: `Unknown provider: ${provider}` });
}

/** Probes Ollama, ComfyUI, and server-side env keys with short timeouts. */
async function probeEngines() {
  const probe = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      return { online: false, error: err.message };
    }
  };

  const [ollama, comfy] = await Promise.all([
    probe(async () => {
      const data = await getJSON(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
      return { online: true, models: Array.isArray(data.models) ? data.models.map((m) => m.name) : [] };
    }),
    probe(async () => {
      const info = await getJSON(`${COMFY}/object_info/CheckpointLoaderSimple`, { signal: AbortSignal.timeout(1500) });
      const ckpts = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || [];
      return { online: true, checkpoints: Array.isArray(ckpts) ? ckpts : [] };
    }),
  ]);

  return {
    ok: true,
    ollama,
    comfy,
    envKeys: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      openai: Boolean(process.env.OPENAI_API_KEY),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    },
  };
}

/** Submits a tuned text-to-image workflow to ComfyUI and polls until completion. */
async function image(req, res) {
  const { prompt, negative = '', width, height, steps, cfg } = await readBody(req);
  const validSize = (n) => [512, 768, 1024, 1280].includes(n);

  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000 || !validSize(width) || !validSize(height)) {
    return send(res, 400, { error: 'Enter a prompt and a valid size' });
  }

  const safeNegative = typeof negative === 'string' && negative.trim() ? negative.trim().slice(0, 1000) : 'blurry, low quality, watermark';
  const safeSteps = Math.round(clamp(steps, 10, 50, 25));
  const safeCfg = clamp(cfg, 1, 20, 7);

  const info = await getJSON(`${COMFY}/object_info/CheckpointLoaderSimple`);
  const ckpt = process.env.CHECKPOINT || info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0]?.[0];
  if (!ckpt) throw Error('No checkpoint found in ComfyUI/models/checkpoints');

  const node = (class_type, inputs) => ({ class_type, inputs });
  const flow = {
    1: node('CheckpointLoaderSimple', { ckpt_name: ckpt }),
    2: node('CLIPTextEncode', { text: prompt, clip: ['1', 1] }),
    3: node('CLIPTextEncode', { text: safeNegative, clip: ['1', 1] }),
    4: node('EmptyLatentImage', { width, height, batch_size: 1 }),
    5: node('KSampler', {
      model: ['1', 0],
      positive: ['2', 0],
      negative: ['3', 0],
      latent_image: ['4', 0],
      seed: Math.floor(Math.random() * 1e15),
      steps: safeSteps,
      cfg: safeCfg,
      sampler_name: 'euler',
      scheduler: 'normal',
      denoise: 1,
    }),
    6: node('VAEDecode', { samples: ['5', 0], vae: ['1', 2] }),
    7: node('SaveImage', { images: ['6', 0], filename_prefix: 'databot' }),
  };

  const { prompt_id } = await getJSON(`${COMFY}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: flow }),
  });

  for (let i = 0; i < 600; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const job = (await getJSON(`${COMFY}/history/${prompt_id}`))[prompt_id];
    if (!job) continue;
    const img = job.outputs?.['7']?.images?.[0];
    if (!img) throw Error('ComfyUI failed to generate. Check its terminal.');
    const viewRes = await fetch(`${COMFY}/view?${new URLSearchParams(img)}`);
    if (!viewRes.ok) throw Error(`ComfyUI image fetch returned ${viewRes.status}`);
    const base64 = Buffer.from(await viewRes.arrayBuffer()).toString('base64');
    return send(res, 200, { image: `data:image/png;base64,${base64}` });
  }

  throw Error('Image generation timed out');
}

/** Serves files from public/ safely, preventing directory traversal. */
function serveStatic(reqPath, res) {
  const cleanPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, cleanPath);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    return send(res, 403, { error: 'Forbidden' });
  }
  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, { error: 'Not found' });
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
      return send(res, 403, { error: 'Forbidden' });
    }
    const reqPath = (req.url || '/').split('?')[0];

    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'JSON only' });
      const now = Date.now();
      const ip = req.socket.remoteAddress;
      const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
      if (recent.length >= 40) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
      hits.set(ip, [...recent, now]);

      if (reqPath === '/api/chat') return await chat(req, res);
      if (reqPath === '/api/image') return await image(req, res);
      if (reqPath === '/api/fetch-url') return await fetchUrlContext(req, res);
      return send(res, 404, { error: 'Not found' });
    }

    if (req.method === 'GET') {
      if (reqPath === '/api/status') return send(res, 200, await probeEngines());
      if (reqPath === '/api/models') {
        const data = await getJSON(`${OLLAMA}/api/tags`);
        return send(res, 200, data.models.map((m) => m.name));
      }
      return serveStatic(reqPath, res);
    }

    send(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    if (!res.headersSent) {
      send(res, 502, {
        error: err.message === 'fetch failed' ? 'Cannot reach the AI engine. Check Ollama, ComfyUI, or your internet connection.' : err.message,
      });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`DATA BOT: http://localhost:${PORT}`);
});
