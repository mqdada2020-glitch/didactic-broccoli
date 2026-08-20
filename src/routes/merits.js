const express = require('express');
const { v4: uuid } = require('uuid');
const { db, addAuditLog } = require('../db');
const { authMiddleware, requireStaff } = require('../auth');

const router = express.Router();
router.use(authMiddleware);

function actorInfo(req) {
  if (req.user.role === 'teacher') {
    const t = db.get('teachers').find({ id: req.user.teacherId }).value();
    return { actorType: 'teacher', actorId: req.user.teacherId, actorName: t ? t.name : '' };
  }
  const s = db.get('staff').find({ id: req.user.staffId }).value();
  return { actorType: req.user.role, actorId: req.user.staffId, actorName: s ? s.name : '' };
}

router.get('/', (req, res) => {
  let list = db.get('merits').value();
  if (req.user.role === 'teacher') list = list.filter(m => m.teacherId === req.user.teacherId);
  res.json(list);
});

router.post('/', (req, res) => {
  const { studentId, meritTypeId, note, date } = req.body || {};
  if (!studentId || !meritTypeId) return res.status(400).json({ error: 'الطالب ونوع الملاحظة مطلوبان' });

  let teacherId;
  if (req.user.role === 'teacher') {
    teacherId = req.user.teacherId;
    const student = db.get('students').find({ id: studentId }).value();
    const teacher = db.get('teachers').find({ id: teacherId }).value();
    if (!student || !teacher || !(teacher.permissions || []).includes(student.classId)) {
      return res.status(403).json({ error: 'غير مصرح لك بتسجيل ملاحظة لهذا الطالب' });
    }
  } else {
    teacherId = req.body.teacherId || null;
  }

  const merit = { id: uuid(), studentId, meritTypeId, teacherId, date: date || new Date().toISOString(), note: (note || '').trim() };
  db.get('merits').push(merit).write();
  const info = actorInfo(req);
  addAuditLog({ ...info, action: 'create', entity: 'merit', entityId: merit.id, summary: `تسجيل سلوك إيجابي لطالب` });
  res.status(201).json(merit);
});

router.put('/:id', requireStaff, (req, res) => {
  const m = db.get('merits').find({ id: req.params.id });
  if (!m.value()) return res.status(404).json({ error: 'السجل غير موجود' });
  const { studentId, meritTypeId, teacherId, date, note } = req.body || {};
  const updates = {};
  if (studentId !== undefined) updates.studentId = studentId;
  if (meritTypeId !== undefined) updates.meritTypeId = meritTypeId;
  if (teacherId !== undefined) updates.teacherId = teacherId || null;
  if (date !== undefined) updates.date = date;
  if (note !== undefined) updates.note = note.trim();
  m.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'merit', entityId: req.params.id, summary: 'تعديل سجل سلوك إيجابي' });
  res.json(m.value());
});

router.delete('/:id', requireStaff, (req, res) => {
  db.get('merits').remove({ id: req.params.id }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'merit', entityId: req.params.id, summary: 'حذف سجل سلوك إيجابي' });
  res.json({ ok: true });
});

module.exports = router;
