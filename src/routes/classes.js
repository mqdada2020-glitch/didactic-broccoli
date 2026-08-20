const express = require('express');
const { v4: uuid } = require('uuid');
const { db, addAuditLog } = require('../db');
const { authMiddleware, requireSuperAdmin } = require('../auth');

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
  res.json(db.get('classes').value());
});

router.post('/', requireSuperAdmin, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الفصل مطلوب' });
  const cls = { id: uuid(), name };
  db.get('classes').push(cls).write();
  addAuditLog({ ...actorInfo(req), action: 'create', entity: 'class', entityId: cls.id, summary: `إنشاء فصل: ${name}` });
  res.status(201).json(cls);
});

router.put('/:id', requireSuperAdmin, (req, res) => {
  const cls = db.get('classes').find({ id: req.params.id });
  if (!cls.value()) return res.status(404).json({ error: 'الفصل غير موجود' });
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الفصل مطلوب' });
  const oldName = cls.value().name;
  cls.assign({ name }).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'class', entityId: req.params.id, summary: `تعديل اسم فصل: ${oldName} ← ${name}` });
  res.json(cls.value());
});

router.delete('/:id', requireSuperAdmin, (req, res) => {
  const id = req.params.id;
  const cls = db.get('classes').find({ id }).value();
  db.get('classes').remove({ id }).write();
  db.get('students').filter({ classId: id }).each(s => { s.classId = null; }).write();
  db.get('teachers').each(t => { t.permissions = (t.permissions || []).filter(p => p !== id); }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'class', entityId: id, summary: `حذف فصل: ${cls ? cls.name : id}` });
  res.json({ ok: true });
});

module.exports = router;
