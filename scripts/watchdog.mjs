import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const logDir = path.join(rootDir, 'logs');
const port = Number(process.env.PORT || 5173);
const pidFile = path.join(logDir, `watchdog-${port}.pid`);
const logFile = path.join(logDir, `server-${port}.log`);
const MAX_LOG_BYTES = 512 * 1024;
const POLL_INTERVAL_MS = 3000;

fs.mkdirSync(logDir, { recursive: true });

function writeLog(message) {
  const ts = new Date().toISOString();
  const line = `[${ts}] ${message}\n`;
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG_BYTES) {
      const content = fs.readFileSync(logFile, 'utf8');
      fs.writeFileSync(logFile, content.slice(-Math.floor(MAX_LOG_BYTES / 2)), 'utf8');
    }
    fs.appendFileSync(logFile, line, 'utf8');
  } catch {
    // Best-effort logging
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function acquireLock() {
  if (fs.existsSync(pidFile)) {
    const raw = fs.readFileSync(pidFile, 'utf8').trim();
    const existingPid = Number(raw);
    if (existingPid !== process.pid && isPidAlive(existingPid)) {
      writeLog(`Watchdog already active (PID ${existingPid}), exiting duplicate PID ${process.pid}.`);
      process.exit(0);
    }
  }
  fs.writeFileSync(pidFile, String(process.pid), 'utf8');
}

function releaseLock() {
  try {
    if (fs.existsSync(pidFile)) {
      const raw = fs.readFileSync(pidFile, 'utf8').trim();
      if (Number(raw) === process.pid) {
        fs.unlinkSync(pidFile);
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

function probeServerHealthy() {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/network-info',
        timeout: 2500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

acquireLock();
writeLog(`Watchdog started (PID ${process.pid}, port ${port}).`);

let child = null;
let childStartedAt = 0;
let restartDelayMs = 2000;
let shuttingDown = false;
let externalObserved = false;
let checkInFlight = false;
let retryTimer = null;

function spawnPreviewServer() {
  if (shuttingDown || child) return;

  childStartedAt = Date.now();
  const childEnv = { ...process.env, PORT: String(port) };
  const proc = spawn(
    process.execPath,
    [path.join(rootDir, 'scripts', 'dev.mjs'), '--preview'],
    {
      cwd: rootDir,
      env: childEnv,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child = proc;
  externalObserved = false;
  writeLog(`Spawned preview server (PID ${proc.pid}) on port ${port}.`);

  proc.stdout.on('data', (chunk) => {
    const text = String(chunk).trim();
    if (text) writeLog(`[server] ${text}`);
  });
  proc.stderr.on('data', (chunk) => {
    const text = String(chunk).trim();
    if (text) writeLog(`[server:err] ${text}`);
  });

  proc.on('exit', (code, signal) => {
    const livedMs = Date.now() - childStartedAt;
    writeLog(`Preview server (PID ${proc.pid}) exited (code=${code}, signal=${signal}, lived=${livedMs}ms).`);
    if (child === proc) child = null;
    if (shuttingDown) return;

    if (livedMs > 30000) {
      restartDelayMs = 2000;
    } else {
      restartDelayMs = Math.min(restartDelayMs * 2, 15000);
    }

    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void ensureRunning();
    }, restartDelayMs);
  });

  proc.on('error', (err) => {
    writeLog(`Failed to spawn preview server: ${err.message}`);
    if (child === proc) child = null;
  });
}

async function ensureRunning() {
  if (shuttingDown || checkInFlight || child) return;
  checkInFlight = true;
  try {
    const healthy = await probeServerHealthy();
    if (healthy) {
      if (!externalObserved) {
        externalObserved = true;
        writeLog(`Detected active external server on port ${port}; monitoring for takeover if it exits.`);
      }
      restartDelayMs = 2000;
    } else {
      if (externalObserved) {
        writeLog(`External server on port ${port} went offline; taking over immediately.`);
        externalObserved = false;
      }
      spawnPreviewServer();
    }
  } finally {
    checkInFlight = false;
  }
}

void ensureRunning();
const pollTimer = setInterval(() => {
  void ensureRunning();
}, POLL_INTERVAL_MS);

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(pollTimer);
  if (retryTimer) clearTimeout(retryTimer);
  writeLog(`Watchdog shutting down (${reason}).`);
  if (child) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore
    }
  }
  releaseLock();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('exit', releaseLock);
