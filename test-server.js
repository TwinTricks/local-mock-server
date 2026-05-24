// Quick smoke test for the server without VS Code.
const path = require('path');
const fs = require('fs');
const { MockServer } = require('./out/server');

const mocksPath = path.join(__dirname, 'sample-mocks.json');
if (!fs.existsSync(mocksPath)) {
  console.error('sample-mocks.json missing');
  process.exit(1);
}

const server = new MockServer({
  port: 3001,
  cors: true,
  defaultDelayMs: 0,
  onRequest: (e) => console.log(`[req] ${e.method} ${e.path} -> ${e.status} (${e.durationMs}ms) ${e.matchedRoute ?? ''}`),
});

const load = server.loadRoutes(mocksPath);
console.log(`Loaded ${load.count} routes`);
load.errors.forEach((e) => console.log('  !', e));

server.start().then(async () => {
  console.log('Listening on http://localhost:3001');
  console.log('Hitting GET /api/users ...');
  const res = await fetch('http://localhost:3001/api/users');
  console.log('  status:', res.status);
  console.log('  body:  ', await res.text());

  console.log('Hitting GET /api/users/42 ...');
  const res2 = await fetch('http://localhost:3001/api/users/42');
  console.log('  status:', res2.status);
  console.log('  body:  ', await res2.text());

  console.log('Hitting POST /api/users ...');
  const res3 = await fetch('http://localhost:3001/api/users', { method: 'POST' });
  console.log('  status:', res3.status);
  console.log('  body:  ', await res3.text());

  await server.stop();
  console.log('Stopped.');
});
