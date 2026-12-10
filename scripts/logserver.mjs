#!/usr/bin/env node
/**
 * Serveur de logs de développement : reçoit les journaux envoyés par l'app et le diagnostic
 * depuis la TV (POST /log, texte) et les affiche + les ajoute à logs/tv.log.
 * Activé dans les builds si DEV_LOG_URL est défini dans .env (ex. http://<IP du PC>:8765/log).
 */
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOG_DIR = join(ROOT, 'logs');
const PORT = Number(process.env.PORT || 8765);
mkdirSync(LOG_DIR, { recursive: true });

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  if (req.method !== 'POST' || !req.url.startsWith('/log')) { res.writeHead(404); res.end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', () => {
    const stamp = new Date().toISOString().slice(11, 19);
    const text = body.split('\n').map((l) => `${stamp} ${l}`).join('\n');
    console.log(text);
    appendFileSync(join(LOG_DIR, 'tv.log'), text + '\n');
    res.writeHead(204);
    res.end();
  });
}).listen(PORT, '0.0.0.0', () => console.log(`Serveur de logs prêt sur le port ${PORT}`));
