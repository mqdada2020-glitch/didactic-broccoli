const express = require('express');
const { v4: uuid } = require('uuid');
const { db, addAuditLog } = require('../db');
const { authMiddleware, requireSuperAdmin } = require('../auth');

const router = express.Router();
router.use(authMiddleware);

function actorInfo(req) {
  const s = db.get('staff').find({ id: req.user.staffId }).value();
  return { actorType: req.user.role, actorId: req.user.staffId, actorName: s ? s.name : '' };
}

router.get('/', (req, res) => {
  res.json(db.get('violationTypes').value());
});

router.post('/', requireSuperAdmin, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم نوع المخالفة مطلوب' });
  const actions = req.body.actions || {};
  const points = Number.isFinite(req.body.points) ? req.body.points : -5;
  const vt = { id: uuid(), name, points, actions: { 1: (actions[1]||'').trim(), 2: (actions[2]||'').trim(), 3: (actions[3]||'').trim() } };
  db.get('violationTypes').push(vt).write();
  addAuditLog({ ...actorInfo(req), action: 'create', entity: 'violationType', entityId: vt.id, summary: `إضافة نوع مخالفة: ${name}` });
  res.status(201).json(vt);
});

router.put('/:id', requireSuperAdmin, (req, res) => {
  const vt = db.get('violationTypes').find({ id: req.params.id });
  if (!vt.value()) return res.status(404).json({ error: 'نوع المخالفة غير موجود' });
  const updates = {};
  if (req.body.name !== undefined) {
    const name = req.body.name.trim();
    if (!name) return res.status(400).json({ error: 'اسم نوع المخالفة مطلوب' });
    updates.name = name;
  }
  if (req.body.points !== undefined && Number.isFinite(req.body.points)) updates.points = req.body.points;
  if (req.body.actions !== undefined) {
    const a = req.body.actions || {};
    updates.actions = { 1: (a[1]||'').trim(), 2: (a[2]||'').trim(), 3: (a[3]||'').trim() };
  }
  vt.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'violationType', entityId: req.params.id, summary: `تعديل نوع مخالفة: ${vt.value().name}` });
  res.json(vt.value());
});

router.delete('/:id', requireSuperAdmin, (req, res) => {
  const vt = db.get('violationTypes').find({ id: req.params.id }).value();
  db.get('violationTypes').remove({ id: req.params.id }).write();
  db.get('violations').remove({ typeId: req.params.id }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'violationType', entityId: req.params.id, summary: `حذف نوع مخالفة: ${vt ? vt.name : req.params.id}` });
  res.json({ ok: true });
});

module.exports = router;
