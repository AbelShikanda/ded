import fs from 'node:fs';
import { loadConfig } from './config.js';
import { openDatabase } from './db/index.js';
import { buildApp } from './app.js';

async function main() {
  const config = loadConfig();
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const db = openDatabase(config.dbPath);
  const app = await buildApp({ db, config });
  try {
    await app.listen({ port: config.port, host: config.host });
    app.log.info({ db: config.dbPath, uploadDir: config.uploadDir, env: config.env }, 'Digital Executive Diary API ready');
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
  const shutdown = async () => {
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
main();
