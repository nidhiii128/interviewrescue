import { createApp } from './app.js';
import { aiEnabled } from './ai.js';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
createApp({ dbFile: process.env.DB_FILE || 'rescue.db' }).listen(port, host, () => {
  console.log(`Interview Rescue on http://localhost:${port} (${aiEnabled() ? 'AI mode' : 'basic mode, no AI key'})`);
});
