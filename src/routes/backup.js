const express = require('express');
const { db, dbPath } = require('../db');
const { runBackup, listBackups } = require('../backup');
const { authMiddleware, requireSuperAdmin } = require('../auth');

const router = express.Router();
router.use(authMiddleware, requireSuperAdmin);

router.get('/status', (req, res) => {
  res.json({ lastBackupAt: db.get('meta.lastBackupAt').value() || null, backups: listBackups() });
});

router.post('/run', (req, res) => {
  const dest = runBackup();
  if (!dest) return res.status(500).json({ error: 'تعذّر أخذ نسخة احتياطية' });
  res.json({ ok: true, lastBackupAt: db.get('meta.lastBackupAt').value() });
});

router.get('/download', (req, res) => {
  res.download(dbPath, 'school-violations-backup.json');
});

module.exports = router;
