const express = require('express');
const { db } = require('../db');
const { authMiddleware, requireStaff } = require('../auth');

const router = express.Router();
router.use(authMiddleware, requireStaff);

router.get('/repeat-offenders', (req, res) => {
  const violations = db.get('violations').value();
  const map = {};
  violations.forEach(v => {
    const key = v.studentId + '|' + v.typeId;
    (map[key] = map[key] || []).push(v);
  });
  const result = [];
  Object.keys(map).forEach(key => {
    const list = map[key].slice().sort((a, b) => a.date.localeCompare(b.date));
    if (list.length >= 3) {
      const [studentId, typeId] = key.split('|');
      result.push({ studentId, typeId, count: list.length, list });
    }
  });
  result.sort((a, b) => b.count - a.count);
  res.json(result);
});

// ملف الطالب الكامل: كل مخالفاته وملاحظاته الإيجابية ورصيده
router.get('/student/:id', (req, res) => {
  const student = db.get('students').find({ id: req.params.id }).value();
  if (!student) return res.status(404).json({ error: 'الطالب غير موجود' });

  const violations = db.get('violations').filter({ studentId: req.params.id }).value();
  const merits = db.get('merits').filter({ studentId: req.params.id }).value();
  const violationTypes = db.get('violationTypes').value();
  const meritTypes = db.get('meritTypes').value();

  let balance = 0;
  violations.forEach(v => {
    const vt = violationTypes.find(t => t.id === v.typeId);
    balance += vt && Number.isFinite(vt.points) ? vt.points : -5;
  });
  merits.forEach(m => {
    const mt = meritTypes.find(t => t.id === m.meritTypeId);
    balance += mt && Number.isFinite(mt.points) ? mt.points : 5;
  });

  res.json({ student, violations, merits, balance });
});

// إحصائيات عامة للوحة المؤشرات
router.get('/statistics', (req, res) => {
  const violations = db.get('violations').value();
  const students = db.get('students').value();
  const classes = db.get('classes').value();
  const violationTypes = db.get('violationTypes').value();

  const byType = {};
  const byClass = {};
  const byMonth = {};

  violations.forEach(v => {
    byType[v.typeId] = (byType[v.typeId] || 0) + 1;
    const student = students.find(s => s.id === v.studentId);
    const classId = student ? student.classId : null;
    if (classId) byClass[classId] = (byClass[classId] || 0) + 1;
    const month = (v.date || '').slice(0, 7); // YYYY-MM
    if (month) byMonth[month] = (byMonth[month] || 0) + 1;
  });

  const typeStats = Object.keys(byType).map(id => ({
    id, name: (violationTypes.find(t => t.id === id) || {}).name || 'غير معروف', count: byType[id]
  })).sort((a, b) => b.count - a.count);

  const classStats = Object.keys(byClass).map(id => ({
    id, name: (classes.find(c => c.id === id) || {}).name || 'غير معروف', count: byClass[id]
  })).sort((a, b) => b.count - a.count);

  const monthStats = Object.keys(byMonth).sort().map(month => ({ month, count: byMonth[month] }));

  res.json({
    totalViolations: violations.length,
    totalStudents: students.length,
    totalClasses: classes.length,
    byType: typeStats,
    byClass: classStats,
    byMonth: monthStats
  });
});

router.get('/audit-log', (req, res) => {
  const list = db.get('auditLog').value().slice().reverse();
  res.json(list.slice(0, 500));
});

module.exports = router;
