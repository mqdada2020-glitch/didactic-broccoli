const express = require('express');
const bcrypt = require('bcryptjs');
const { db, addAuditLog } = require('../db');
const { signToken, authMiddleware } = require('../auth');

const router = express.Router();

const cookieOpts = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 12 * 60 * 60 * 1000
};

router.post('/login', (req, res) => {
  const { username, password, role } = req.body || {};
  if (!username || !password || !role) {
    return res.status(400).json({ error: 'أدخل اسم المستخدم وكلمة المرور ونوع الحساب' });
  }

  if (role === 'staff') {
    const person = db.get('staff').find({ username }).value();
    if (!person || !bcrypt.compareSync(password, person.passwordHash)) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }
    const token = signToken({ role: person.role, staffId: person.id, username });
    res.cookie('token', token, cookieOpts);
    addAuditLog({ actorType: person.role, actorId: person.id, actorName: person.name, action: 'login', entity: 'staff', entityId: person.id, summary: 'تسجيل دخول' });
    return res.json({ role: person.role, name: person.name, staffId: person.id });
  }

  if (role === 'teacher') {
    const teacher = db.get('teachers').find({ username }).value();
    if (!teacher || !bcrypt.compareSync(password, teacher.passwordHash)) {
      return res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
    }
    const token = signToken({ role: 'teacher', teacherId: teacher.id, username });
    res.cookie('token', token, cookieOpts);
    return res.json({ role: 'teacher', name: teacher.name, teacherId: teacher.id, permissions: teacher.permissions || [] });
  }

  return res.status(400).json({ error: 'نوع حساب غير معروف' });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token');
  res.json({ ok: true });
});

router.get('/me', authMiddleware, (req, res) => {
  if (req.user.role === 'super_admin' || req.user.role === 'supervisor') {
    const person = db.get('staff').find({ id: req.user.staffId }).value();
    if (!person) return res.status(401).json({ error: 'الحساب لم يعد موجودًا' });
    return res.json({ role: person.role, name: person.name, staffId: person.id });
  }
  const teacher = db.get('teachers').find({ id: req.user.teacherId }).value();
  if (!teacher) return res.status(401).json({ error: 'الحساب لم يعد موجودًا' });
  res.json({ role: 'teacher', name: teacher.name, teacherId: teacher.id, permissions: teacher.permissions || [] });
});

// كل مستخدم (إداري أو معلم) يمكنه تغيير كلمة مروره الخاصة
router.post('/change-password', authMiddleware, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' });
  }

  if (req.user.role === 'super_admin' || req.user.role === 'supervisor') {
    const person = db.get('staff').find({ id: req.user.staffId });
    if (!bcrypt.compareSync(currentPassword, person.value().passwordHash)) {
      return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }
    person.assign({ passwordHash: bcrypt.hashSync(newPassword, 10) }).write();
    return res.json({ ok: true });
  }

  const teacher = db.get('teachers').find({ id: req.user.teacherId });
  if (!bcrypt.compareSync(currentPassword, teacher.value().passwordHash)) {
    return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة' });
  }
  teacher.assign({ passwordHash: bcrypt.hashSync(newPassword, 10) }).write();
  res.json({ ok: true });
});

module.exports = router;
