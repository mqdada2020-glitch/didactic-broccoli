const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuid } = require('uuid');
const { db, addAuditLog } = require('../db');
const { authMiddleware, requireSuperAdmin } = require('../auth');

const router = express.Router();
router.use(authMiddleware, requireSuperAdmin);

function sanitize(p) { const { passwordHash, ...rest } = p; return rest; }

router.get('/', (req, res) => {
  res.json(db.get('staff').value().map(sanitize));
});

router.post('/', (req, res) => {
  const { name, username, password, role } = req.body || {};
  if (!name || !username || !password || !role) {
    return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
  }
  if (!['super_admin', 'supervisor'].includes(role)) {
    return res.status(400).json({ error: 'صلاحية غير معروفة' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
  if (db.get('staff').find({ username }).value()) {
    return res.status(400).json({ error: 'اسم المستخدم مستخدم بالفعل' });
  }
  const person = { id: uuid(), name: name.trim(), username: username.trim(), passwordHash: bcrypt.hashSync(password, 10), role };
  db.get('staff').push(person).write();
  addAuditLog({ actorType: req.user.role, actorId: req.user.staffId, actorName: (db.get('staff').find({id:req.user.staffId}).value()||{}).name, action: 'create', entity: 'staff', entityId: person.id, summary: `إنشاء حساب إداري: ${person.name} (${role === 'super_admin' ? 'مسؤول رئيسي' : 'مشرف'})` });
  res.status(201).json(sanitize(person));
});

router.put('/:id', (req, res) => {
  const p = db.get('staff').find({ id: req.params.id });
  if (!p.value()) return res.status(404).json({ error: 'الحساب غير موجود' });

  const { name, username, password, role } = req.body || {};
  const updates = {};
  if (name !== undefined) updates.name = name.trim();
  if (username !== undefined) {
    const existing = db.get('staff').find({ username }).value();
    if (existing && existing.id !== req.params.id) return res.status(400).json({ error: 'اسم المستخدم مستخدم بالفعل' });
    updates.username = username.trim();
  }
  if (role !== undefined) {
    if (!['super_admin', 'supervisor'].includes(role)) return res.status(400).json({ error: 'صلاحية غير معروفة' });
    const otherSuperAdmins = db.get('staff').value().filter(s => s.role === 'super_admin' && s.id !== req.params.id);
    if (role === 'supervisor' && p.value().role === 'super_admin' && otherSuperAdmins.length === 0) {
      return res.status(400).json({ error: 'لا يمكن إزالة صلاحية المسؤول الرئيسي الوحيد في النظام' });
    }
    updates.role = role;
  }
  if (password) {
    if (password.length < 6) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    updates.passwordHash = bcrypt.hashSync(password, 10);
  }
  p.assign(updates).write();
  addAuditLog({ actorType: req.user.role, actorId: req.user.staffId, actorName: (db.get('staff').find({id:req.user.staffId}).value()||{}).name, action: 'update', entity: 'staff', entityId: req.params.id, summary: `تعديل حساب إداري: ${p.value().name}` });
  res.json(sanitize(p.value()));
});

router.delete('/:id', (req, res) => {
  if (req.params.id === req.user.staffId) return res.status(400).json({ error: 'لا يمكنك حذف حسابك الخاص' });
  const target = db.get('staff').find({ id: req.params.id }).value();
  if (!target) return res.status(404).json({ error: 'الحساب غير موجود' });
  const otherSuperAdmins = db.get('staff').value().filter(s => s.role === 'super_admin' && s.id !== req.params.id);
  if (target.role === 'super_admin' && otherSuperAdmins.length === 0) {
    return res.status(400).json({ error: 'لا يمكن حذف المسؤول الرئيسي الوحيد في النظام' });
  }
  db.get('staff').remove({ id: req.params.id }).write();
  addAuditLog({ actorType: req.user.role, actorId: req.user.staffId, actorName: (db.get('staff').find({id:req.user.staffId}).value()||{}).name, action: 'delete', entity: 'staff', entityId: req.params.id, summary: `حذف حساب إداري: ${target.name}` });
  res.json({ ok: true });
});

module.exports = router;
