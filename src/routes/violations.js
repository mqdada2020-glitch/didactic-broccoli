const express = require('express');
const path = require('path');
const multer = require('multer');
const { v4: uuid } = require('uuid');
const { db, addAuditLog, uploadsDir } = require('../db');
const { authMiddleware, requireStaff } = require('../auth');
const { sendMail, isConfigured } = require('../mailer');

const router = express.Router();
router.use(authMiddleware);

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => cb(null, uuid() + path.extname(file.originalname).slice(0, 10))
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = ['.png', '.jpg', '.jpeg', '.webp', '.pdf'].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : new Error('نوع الملف غير مدعوم (الصور أو PDF فقط)'), ok);
  }
});

function actorInfo(req) {
  if (req.user.role === 'teacher') {
    const t = db.get('teachers').find({ id: req.user.teacherId }).value();
    return { actorType: 'teacher', actorId: req.user.teacherId, actorName: t ? t.name : '' };
  }
  const s = db.get('staff').find({ id: req.user.staffId }).value();
  return { actorType: req.user.role, actorId: req.user.staffId, actorName: s ? s.name : '' };
}

function occurrenceCount(studentId, typeId, uptoDate) {
  return db.get('violations').filter(v => v.studentId === studentId && v.typeId === typeId && (!uptoDate || v.date <= uptoDate)).value().length;
}

router.get('/', (req, res) => {
  let list = db.get('violations').value();
  if (req.user.role === 'teacher') list = list.filter(v => v.teacherId === req.user.teacherId);
  res.json(list);
});

router.post('/', (req, res) => {
  const { studentId, typeId, note, date } = req.body || {};
  if (!studentId || !typeId) return res.status(400).json({ error: 'الطالب ونوع المخالفة مطلوبان' });

  let teacherId;
  if (req.user.role === 'teacher') {
    teacherId = req.user.teacherId;
    const student = db.get('students').find({ id: studentId }).value();
    const teacher = db.get('teachers').find({ id: teacherId }).value();
    if (!student || !teacher || !(teacher.permissions || []).includes(student.classId)) {
      return res.status(403).json({ error: 'غير مصرح لك بتسجيل مخالفة لهذا الطالب' });
    }
  } else {
    teacherId = req.body.teacherId || null;
  }

  const violation = { id: uuid(), studentId, typeId, teacherId, date: date || new Date().toISOString(), note: (note || '').trim(), attachmentPath: null };
  db.get('violations').push(violation).write();
  const occurrence = occurrenceCount(studentId, typeId, violation.date);

  const info = actorInfo(req);
  addAuditLog({ ...info, action: 'create', entity: 'violation', entityId: violation.id, summary: `تسجيل مخالفة (المرة ${occurrence})` });

  // إشعار ولي الأمر تلقائيًا عند بلوغ العتبة
  const threshold = Number(process.env.NOTIFY_THRESHOLD || 3);
  let notification = null;
  if (occurrence >= threshold) {
    const student = db.get('students').find({ id: studentId }).value();
    const vt = db.get('violationTypes').find({ id: typeId }).value();
    const subject = `إشعار بشأن تكرار مخالفة سلوكية — ${student ? student.name : ''}`;
    const text = `عزيزي ولي أمر الطالب/ة ${student ? student.name : ''}،\n\nنحيطكم علمًا بأن الطالب/ة قد كرر مخالفة "${vt ? vt.name : ''}" لعدد ${occurrence} مرات حتى الآن.\nالإجراء المتخذ: ${vt && vt.actions && vt.actions[Math.min(occurrence,3)] ? vt.actions[Math.min(occurrence,3)] : 'حسب لوائح المدرسة'}\n\nنرجو التواصل مع إدارة المدرسة لمزيد من التفاصيل.\n\nمع التحية،\nإدارة شؤون الطلاب`;
    notification = { subject, text, parentEmail: student ? student.parentEmail : '', smtpConfigured: isConfigured() };
    if (student && student.parentEmail && isConfigured()) {
      sendMail(student.parentEmail, subject, text).then(r => {
        if (r.sent) addAuditLog({ actorType: 'system', actorId: null, actorName: 'النظام', action: 'notify', entity: 'violation', entityId: violation.id, summary: `تم إرسال إشعار لولي أمر ${student.name}` });
      });
      notification.autoSent = true;
    }
  }

  res.status(201).json({ violation, occurrence, notification });
});

router.post('/:id/attachment', requireStaff, upload.single('file'), (req, res) => {
  const v = db.get('violations').find({ id: req.params.id });
  if (!v.value()) return res.status(404).json({ error: 'السجل غير موجود' });
  if (!req.file) return res.status(400).json({ error: 'لم يتم إرفاق ملف' });
  v.assign({ attachmentPath: '/uploads/' + req.file.filename }).write();
  addAuditLog({ ...actorInfo(req), action: 'attach', entity: 'violation', entityId: req.params.id, summary: 'إرفاق مستند/صورة' });
  res.json(v.value());
});

router.put('/:id', requireStaff, (req, res) => {
  const v = db.get('violations').find({ id: req.params.id });
  if (!v.value()) return res.status(404).json({ error: 'السجل غير موجود' });
  const { studentId, typeId, teacherId, date, note } = req.body || {};
  const updates = {};
  if (studentId !== undefined) updates.studentId = studentId;
  if (typeId !== undefined) updates.typeId = typeId;
  if (teacherId !== undefined) updates.teacherId = teacherId || null;
  if (date !== undefined) updates.date = date;
  if (note !== undefined) updates.note = note.trim();
  v.assign(updates).write();
  addAuditLog({ ...actorInfo(req), action: 'update', entity: 'violation', entityId: req.params.id, summary: 'تعديل سجل مخالفة' });
  res.json(v.value());
});

router.delete('/:id', requireStaff, (req, res) => {
  db.get('violations').remove({ id: req.params.id }).write();
  addAuditLog({ ...actorInfo(req), action: 'delete', entity: 'violation', entityId: req.params.id, summary: 'حذف سجل مخالفة' });
  res.json({ ok: true });
});

module.exports = router;
