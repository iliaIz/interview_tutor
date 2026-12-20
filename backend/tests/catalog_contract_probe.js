/**
 * catalog_contract_probe.js
 * Real-wire probe for Spec 73 T08: seeds the real JSON catalogs into :memory:
 * SQLite, serves the real GET /api/practice/challenges response and prints the
 * derived summary + response for the frontend catalog contract test.
 */

process.env.DB_PATH = ':memory:';

const express = require('express');
const http = require('http');

const { db, seedCodingChallenges, ChallengeCatalogLoader } = require('../dist/services/db');
const { authService } = require('../dist/services/authService');
const practiceRouter = require('../dist/routes/practice').default || require('../dist/routes/practice');

async function main() {
  db.pragma('foreign_keys = ON');
  db.prepare('INSERT OR IGNORE INTO users (id, name, role) VALUES (?, ?, ?)').run('catalog_probe', 'Catalog Probe', 'user');
  seedCodingChallenges();
  const token = authService.createSession('catalog_probe', 'Probe/1.0', '127.0.0.1');
  const summary = ChallengeCatalogLoader.loadMutationCatalogSummary();

  const app = express();
  app.use(express.json());
  app.use('/api/practice', practiceRouter);
  const server = await new Promise((resolve) => {
    const s = http.createServer(app);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const port = server.address().port;
    const res = await fetch(`http://127.0.0.1:${port}/api/practice/challenges`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const body = await res.json();
    process.stdout.write(`__CATALOG_PROBE__${JSON.stringify({ summary, status: res.status, body })}\n`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
