import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const RESOLVED_ENV_PATH = path.join(PROJECT_ROOT, '.env');
export const RESOLVED_ENV_LOCAL_PATH = path.join(PROJECT_ROOT, '.env.local');

let envLoadSucceeded = false;
let envFileFound = false;

export function loadProjectEnv(): void {
  envFileFound = fs.existsSync(RESOLVED_ENV_PATH);
  let ok = true;

  if (envFileFound) {
    const res = dotenv.config({ path: RESOLVED_ENV_PATH, override: false });
    if (res.error) ok = false;
  }

  if (fs.existsSync(RESOLVED_ENV_LOCAL_PATH)) {
    const resLocal = dotenv.config({ path: RESOLVED_ENV_LOCAL_PATH, override: false });
    if (resLocal.error) ok = false;
  }

  envLoadSucceeded = ok;
}

// Execute immediately upon module load (imported first in server/index.ts)
loadProjectEnv();

export function getEnvDiagnostics() {
  const waqiRaw = process.env.WAQI_API_TOKEN ?? process.env.WAQI_API_KEY;
  const openaqRaw = process.env.OPENAQ_API_KEY;
  return {
    envFileFound,
    envLoadSucceeded,
    resolvedEnvPath: RESOLVED_ENV_PATH,
    cwd: process.cwd(),
    waqiTokenPresent: waqiRaw !== undefined,
    waqiTokenNonEmpty: Boolean(waqiRaw && waqiRaw.trim().length > 0),
    openaqKeyPresent: openaqRaw !== undefined,
    openaqKeyNonEmpty: Boolean(openaqRaw && openaqRaw.trim().length > 0),
  };
}
