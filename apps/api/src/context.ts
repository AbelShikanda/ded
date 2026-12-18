import type { DB } from './db/index.js';
import type { AppConfig } from './config.js';
export interface AppContext { db: DB; config: AppConfig; }
