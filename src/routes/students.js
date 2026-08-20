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
  let list = db.get('students').value();
  if (req.query.classId) list = list.filter(s => s.classId === req.query.classId);
  res.json(list);
});

router.post('/', requireStaff, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الطالب مطلوب' });
  const student = {
    id: uuid(),
    name,
    classId: req.body.classId || null,
    parentEmail: (req.body.parentEmail || '').trim(),
    parentPhone: (req.body.parentPhone || '').trim()
  };
  db.get('students').push(student).write();
  addAuditLog({ ...actorInfo(req), action: 'create', entity: 'student', entityId: student.id, summary: `إضافة طالب: ${name}` });
  res.status(201).json(student);
});

router.post('/import', requireStaff, (req, res) => {
  const { names, classId } = req.body || {};
  if (!classId) return res.status(400).json({ error: 'حدد الفصل المستهدف' });
  if (!Array.isArray(names) || names.length === 0) return res.status(400).json({ error: 'أدخل أسماء الطلاب' });
  const created = names.map(n => (n || '').trim()).filter(Boolean).map(name => ({ id: uuid(), name, classId, parentEmail: '', parentPhone: '' }));
  created.forEach(s => db.get('students').push(s).write());
  addAuditLog({ ...actorInfo(req), action: 'import', entity: 'student', entityId: classId, summary: `استيراد ${created.length} طالبًا` });
  res.status(201).json(created);
});

router.put('/:id', requireStaff, (req, res) => {
  const s = db.get('students').find({ id: req.params.id });
  if (!s.value()) return res.status(404).json({ error: 'الطالب غير موجود' });
  const updates = {};
  if (req.body.name !== undefined) {
    const name = req.body.name.trim();
    if (!name) return res.status(400).json({ error: 'اسم الطالب مطلوب' });
    updates.name = name;
  }
  if (req.body.classId !== undefined) updates.classId = req.body.classId || null;
  if (req.body.parentEmail !== undefined) updates.parentEmail = (req.body.parentEmail || '').trim();
  if (req.body.parentPhone !== undefined) updates.parentPhone = (req.body.parentPhone || '').trim();
  s.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'student', entityId: req.params.id, summary: `تعديل بيانات طالب: ${s.value().name}` });
  res.json(s.value());
});

router.delete('/:id', requireStaff, (req, res) => {
  const s = db.get('students').find({ id: req.params.id }).value();
  db.get('students').remove({ id: req.params.id }).write();
  db.get('violations').remove({ studentId: req.params.id }).write();
  db.get('merits').remove({ studentId: req.params.id }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'student', entityId: req.params.id, summary: `حذف طالب: ${s ? s.name : req.params.id}` });
  res.json({ ok: true });
});

module.exports = router;
