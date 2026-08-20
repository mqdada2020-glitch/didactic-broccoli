require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const { uploadsDir } = require('./src/db');
const { startScheduler } = require('./src/backup');

const app = express();

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/staff', require('./src/routes/staff'));
app.use('/api/classes', require('./src/routes/classes'));
app.use('/api/students', require('./src/routes/students'));
app.use('/api/teachers', require('./src/routes/teachers'));
app.use('/api/violation-types', require('./src/routes/violationTypes'));
app.use('/api/violations', require('./src/routes/violations'));
app.use('/api/merit-types', require('./src/routes/meritTypes'));
app.use('/api/merits', require('./src/routes/merits'));
app.use('/api/reports', require('./src/routes/reports'));
app.use('/api/backup', require('./src/routes/backup'));

// أي مسار غير API يعيد توجيهه لواجهة التطبيق (Single Page App)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// معالج أخطاء عام (يلتقط مثلاً أخطاء رفع الملفات)
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'حدث خطأ في الخادم' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('الخادم يعمل الآن على المنفذ ' + PORT);
  startScheduler();
});
