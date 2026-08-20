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
  res.json(db.get('meritTypes').value());
});

router.post('/', requireSuperAdmin, (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'اسم الملاحظة الإيجابية مطلوب' });
  const points = Number.isFinite(req.body.points) ? Math.abs(req.body.points) : 5;
  const mt = { id: uuid(), name, points };
  db.get('meritTypes').push(mt).write();
  addAuditLog({ ...actorInfo(req), action: 'create', entity: 'meritType', entityId: mt.id, summary: `إضافة نوع سلوك إيجابي: ${name}` });
  res.status(201).json(mt);
});

router.put('/:id', requireSuperAdmin, (req, res) => {
  const mt = db.get('meritTypes').find({ id: req.params.id });
  if (!mt.value()) return res.status(404).json({ error: 'النوع غير موجود' });
  const updates = {};
  if (req.body.name !== undefined) {
    const name = req.body.name.trim();
    if (!name) return res.status(400).json({ error: 'اسم الملاحظة مطلوب' });
    updates.name = name;
  }
  if (req.body.points !== undefined && Number.isFinite(req.body.points)) updates.points = Math.abs(req.body.points);
  mt.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'meritType', entityId: req.params.id, summary: `تعديل نوع سلوك إيجابي: ${mt.value().name}` });
  res.json(mt.value());
});

router.delete('/:id', requireSuperAdmin, (req, res) => {
  const mt = db.get('meritTypes').find({ id: req.params.id }).value();
  db.get('meritTypes').remove({ id: req.params.id }).write();
  db.get('merits').remove({ meritTypeId: req.params.id }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'meritType', entityId: req.params.id, summary: `حذف نوع سلوك إيجابي: ${mt ? mt.name : req.params.id}` });
  res.json({ ok: true });
});

module.exports = router;
