import { fileURLToPath } from 'node:url';
import { loadFiles } from './files.ts';
import { createGameServer } from './server.ts';

const port = Number(process.env.PORT) || 3000;
const files = loadFiles(fileURLToPath(new URL('../dist-online', import.meta.url)));
const server = createGameServer(files);
server.listen(port, () => console.log(`Listening on port ${port}`));
// Hosts ask politely before they stop or replace a server.
process.on('SIGTERM', () => {
  server.close();
  process.exit(0);
});
