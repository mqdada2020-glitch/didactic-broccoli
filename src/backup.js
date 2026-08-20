const fs = require('fs');
const path = require('path');
const { db, dbPath, backupsDir } = require('./db');

function runBackup() {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(backupsDir, `db-${stamp}.json`);
    fs.copyFileSync(dbPath, dest);
    db.set('meta.lastBackupAt', new Date().toISOString()).write();

    // الاحتفاظ بآخر 30 نسخة فقط
    const files = fs.readdirSync(backupsDir).filter(f => f.startsWith('db-') && f.endsWith('.json')).sort();
    if (files.length > 30) {
      files.slice(0, files.length - 30).forEach(f => fs.unlinkSync(path.join(backupsDir, f)));
    }
    return dest;
  } catch (e) {
    console.error('فشل أخذ نسخة احتياطية:', e.message);
    return null;
  }
}

function startScheduler() {
  // نسخة عند بدء التشغيل، ثم كل 24 ساعة
  runBackup();
  setInterval(runBackup, 24 * 60 * 60 * 1000);
}

function listBackups() {
  if (!fs.existsSync(backupsDir)) return [];
  return fs.readdirSync(backupsDir)
    .filter(f => f.startsWith('db-') && f.endsWith('.json'))
    .sort()
    .reverse()
    .map(f => {
      const stat = fs.statSync(path.join(backupsDir, f));
      return { file: f, sizeKB: Math.round(stat.size / 1024), createdAt: stat.mtime.toISOString() };
    });
}

module.exports = { runBackup, startScheduler, listBackups };
