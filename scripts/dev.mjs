import { createServer } from 'node:http';
import { loadLocalEnv } from './env.mjs';
import { previewOrigin } from './preview.mjs';
import './build.mjs';

const env = await loadLocalEnv();
env.LOCAL_DEV = 'true';

const port = Number(process.argv[2] || process.env.PORT || 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Use a local port from 1024 to 65535.');
}

const { default: worker, CHARACTERS } = await import('../dist/server/index.js');

const server = createServer(async (req, res) => {
  try {
    const parts = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 100000) {
        res.writeHead(413);
        res.end('Request too large');
        return;
      }
      parts.push(chunk);
    }
    const body = Buffer.concat(parts);
    const request = new Request(previewOrigin(req.headers.host, port) + req.url, {
      method: req.method,
      headers: req.headers,
      ...(body.length ? { body } : {})
    });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end('Preview request failed');
  }
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Choose another port with npm run dev -- 4175.`
    : 'Could not start the local server.');
  process.exitCode = 1;
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Character Trainer: http://127.0.0.1:${port}`);
  console.log(`OpenRouter server key: ${env.OPENROUTER_API_KEY?.trim() ? 'configured' : 'not configured'}. Characters: ${CHARACTERS.map(c => c.id).join(', ')}.`);
});
