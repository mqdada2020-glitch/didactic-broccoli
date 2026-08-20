const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuid } = require('uuid');
const { db, addAuditLog } = require('../db');
const { authMiddleware, requireSuperAdmin } = require('../auth');

const router = express.Router();
router.use(authMiddleware, requireSuperAdmin);

function sanitize(t) { const { passwordHash, ...rest } = t; return rest; }
function actorInfo(req) {
  const s = db.get('staff').find({ id: req.user.staffId }).value();
  return { actorType: req.user.role, actorId: req.user.staffId, actorName: s ? s.name : '' };
}

router.get('/', (req, res) => {
  res.json(db.get('teachers').value().map(sanitize));
});

router.post('/', (req, res) => {
  const { name, username, password, permissions } = req.body || {};
  if (!name || !username || !password) return res.status(400).json({ error: 'الاسم واسم المستخدم وكلمة المرور كلها مطلوبة' });
  if (password.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
  if (db.get('teachers').find({ username }).value()) return res.status(400).json({ error: 'اسم المستخدم هذا مستخدم بالفعل' });
  const teacher = { id: uuid(), name: name.trim(), username: username.trim(), passwordHash: bcrypt.hashSync(password, 10), permissions: Array.isArray(permissions) ? permissions : [] };
  db.get('teachers').push(teacher).write();
  addAuditLog({ ...actorInfo(req), action: 'create', entity: 'teacher', entityId: teacher.id, summary: `إضافة معلم: ${teacher.name}` });
  res.status(201).json(sanitize(teacher));
});

router.put('/:id', (req, res) => {
  const t = db.get('teachers').find({ id: req.params.id });
  if (!t.value()) return res.status(404).json({ error: 'المعلم غير موجود' });
  const { name, username, password, permissions } = req.body || {};
  const updates = {};
  if (name !== undefined) updates.name = name.trim();
  if (username !== undefined) {
    const existing = db.get('teachers').find({ username }).value();
    if (existing && existing.id !== req.params.id) return res.status(400).json({ error: 'اسم المستخدم مستخدم بالفعل لمعلم آخر' });
    updates.username = username.trim();
  }
  if (permissions !== undefined) updates.permissions = Array.isArray(permissions) ? permissions : [];
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    updates.passwordHash = bcrypt.hashSync(password, 10);
  }
  t.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'teacher', entityId: req.params.id, summary: `تعديل بيانات معلم: ${t.value().name}` });
  res.json(sanitize(t.value()));
});

router.delete('/:id', (req, res) => {
  const t = db.get('teachers').find({ id: req.params.id }).value();
  db.get('teachers').remove({ id: req.params.id }).write();
  db.get('violations').filter({ teacherId: req.params.id }).each(v => { v.teacherId = null; }).write();
  db.get('merits').filter({ teacherId: req.params.id }).each(m => { m.teacherId = null; }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'teacher', entityId: req.params.id, summary: `حذف معلم: ${t ? t.name : req.params.id}` });
  res.json({ ok: true });
});

module.exports = router;
