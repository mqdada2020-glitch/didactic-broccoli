const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { v4: uuid } = require('uuid');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
const uploadsDir = path.join(dataDir, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
const backupsDir = path.join(dataDir, 'backups');
if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });

const dbPath = process.env.DB_PATH || path.join(dataDir, 'db.json');
const adapter = new FileSync(dbPath);
const db = low(adapter);

db.defaults({
  admin: null,        // إعداد قديم - يُهاجَر تلقائيًا إلى staff أدناه
  staff: [],           // حسابات الإدارة: super_admin (كامل الصلاحيات) و supervisor (صلاحيات محدودة)
  teachers: [],
  classes: [],
  students: [],
  violationTypes: [],
  violations: [],
  meritTypes: [],
  merits: [],
  auditLog: [],
  meta: { lastBackupAt: null }
}).write();

// ترحيل حساب المسؤول القديم (نسخة سابقة من النظام) إلى نظام الحسابات الجديد
const oldAdmin = db.get('admin').value();
if (oldAdmin && db.get('staff').value().length === 0) {
  db.get('staff').push({
    id: uuid(),
    name: 'مسؤول النظام',
    username: oldAdmin.username,
    passwordHash: oldAdmin.passwordHash,
    role: 'super_admin'
  }).write();
  db.set('admin', null).write();
}

// إنشاء حساب مسؤول رئيسي افتراضي عند أول تشغيل فقط
if (db.get('staff').value().length === 0) {
  const defaultPassword = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';
  db.get('staff').push({
    id: uuid(),
    name: 'مسؤول النظام',
    username: 'admin',
    passwordHash: bcrypt.hashSync(defaultPassword, 10),
    role: 'super_admin'
  }).write();

  console.log('==================================================');
  console.log('تم إنشاء حساب مسؤول رئيسي افتراضي لأول مرة:');
  console.log('اسم المستخدم: admin');
  console.log('كلمة المرور: ' + defaultPassword);
  console.log('من فضلك سجّل الدخول وغيّر كلمة المرور فورًا من "الإعدادات".');
  console.log('==================================================');
}

// ---------------------------------------------------------------------------
// بيانات مبدئية (Seed) لأنواع المخالفات وعقوباتها المتدرجة، مبنية على:
// قرار وزاري رقم ٢٣٤ / ٢٠١٧ بإصدار "لائحة شؤون الطلاب بالمدارس الحكومية" - سلطنة عمان
// (المادة ٣٩: الانضباط السلوكي للطلاب، وبنودها أ - ز)
// ملاحظة: اللائحة الرسمية تتضمن تدرجًا أدق من ٣ مستويات (نصح ← تنبيه ← إنذار ← دراسة حالة
// ← فصل مؤقت ← رفع للجنة بالمديرية)، وقد جرى تبسيطها هنا إلى المستويات الثلاثة التي يدعمها
// النظام. الحالات الأشد (اعتداء بدني، تهديد، إلخ) يجب دائمًا رفعها للجنة شؤون الطلاب
// بالمدرسة بصرف النظر عمّا يعرضه النظام. هذه القيم قابلة للتعديل والحذف والإضافة بالكامل.
// ---------------------------------------------------------------------------
const SEED_VIOLATION_TYPES = [
  {
    name: 'التأخر عن الحصة الدراسية',
    points: -2,
    actions: {
      1: 'نصح الطالب شفهيًا وتوجيهه لعدم التكرار (المادة ٣٩/أ)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)'
    }
  },
  {
    name: 'الغياب عن الحصة بدون عذر مقبول',
    points: -3,
    actions: {
      1: 'نصح الطالب وتوثيق الغياب (المادة ٣١/ب)',
      2: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)',
      3: 'إنذار الطالب وأخذ تعهد من الطالب وولي أمره (ملحق ٥ و٦)'
    }
  },
  {
    name: 'عدم إحضار الكتب أو الدفاتر أو الأدوات المدرسية اللازمة',
    points: -2,
    actions: {
      1: 'نصح الطالب شفهيًا (المادة ٣٩/أ-٦)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)'
    }
  },
  {
    name: 'تعطيل سير الحصة / الإخلال بنظام الفصل',
    points: -3,
    actions: {
      1: 'نصح الطالب شفهيًا وتوجيهه (المادة ٣٩/أ-١، أ-١٢، أ-١٣)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وأخذ تعهد من ولي الأمر (ملحق ٤ و٦)'
    }
  },
  {
    name: 'عدم الاحترام الواجب تجاه المعلم أو الإداريين',
    points: -4,
    actions: {
      1: 'نصح الطالب شفهيًا (المادة ٣٩/أ-٧)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)'
    }
  },
  {
    name: 'استخدام ألفاظ غير لائقة أو الإساءة بالقول لأحد الزملاء',
    points: -3,
    actions: {
      1: 'نصح الطالب شفهيًا (المادة ٣٩/أ-٤)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)'
    }
  },
  {
    name: 'الشجار أو التهديد اللفظي بين الزملاء',
    points: -6,
    actions: {
      1: 'إنذار الطالب كتابيًا وأخذ تعهد من الطالب وولي أمره (المادة ٣٩/ج-٢، ملحق ٥ و٦)',
      2: 'إعداد تقرير دراسة حالة من الأخصائي الاجتماعي/النفسي',
      3: 'رفع الأمر إلى لجنة شؤون الطلاب بالمدرسة للنظر في فصل مؤقت (ملحق ١٥)'
    }
  },
  {
    name: 'الاعتداء البدني على أحد الزملاء',
    points: -10,
    actions: {
      1: 'إنذار فوري ودراسة حالة الطالب (المادة ٣٩/هـ-٥)',
      2: 'فصل مؤقت لا يتجاوز ٣ أيام دراسية مع تعهد الطالب وولي أمره (ملحق ١٤)',
      3: 'رفع الأمر للجنة شؤون الطلاب بالمديرية للنظر في فصل مؤقت (٥-١٠ أيام) (ملحق ١٥)'
    }
  },
  {
    name: 'استخدام الهاتف النقال داخل الحصة لغير غرض تعليمي',
    points: -4,
    actions: {
      1: 'نصح الطالب ومصادرة الجهاز مؤقتًا حتى نهاية اليوم الدراسي (المادة ٣٩/هـ-٢)',
      2: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)',
      3: 'إنذار الطالب وأخذ تعهد من الطالب وولي أمره (ملحق ٥ و٦)'
    }
  },
  {
    name: 'عدم الالتزام بالزي المدرسي المقرر',
    points: -2,
    actions: {
      1: 'نصح الطالب شفهيًا (المادة ٣٩/أ-٢)',
      2: 'نصح الطالب كتابيًا وإخطار ولي الأمر (ملحق ٣)',
      3: 'تنبيه الطالب كتابيًا وإخطار ولي الأمر (ملحق ٤)'
    }
  }
];

const SEED_MERIT_TYPES = [
  { name: 'المشاركة الصفية الفعالة', points: 3 },
  { name: 'الالتزام الكامل بالحضور والانضباط خلال الفصل الدراسي', points: 5 },
  { name: 'مساعدة الزملاء أو العمل التطوعي', points: 4 },
  { name: 'تحسن ملحوظ في السلوك أو التحصيل الدراسي', points: 5 },
  { name: 'المبادرة والقيادة في الأنشطة المدرسية', points: 4 }
];

function seedDefaultsIfNeeded() {
  if (db.get('meta.seeded').value()) return;
  if (db.get('violationTypes').value().length === 0) {
    SEED_VIOLATION_TYPES.forEach(vt => db.get('violationTypes').push({ id: uuid(), ...vt }).write());
  }
  if (db.get('meritTypes').value().length === 0) {
    SEED_MERIT_TYPES.forEach(mt => db.get('meritTypes').push({ id: uuid(), ...mt }).write());
  }
  db.set('meta.seeded', true).write();
}
seedDefaultsIfNeeded();

function addAuditLog(entry) {
  db.get('auditLog').push({
    id: uuid(),
    timestamp: new Date().toISOString(),
    ...entry
  }).write();
  // الاحتفاظ بآخر 5000 سجل تدقيق فقط لتفادي تضخم الملف بلا حدود
  const log = db.get('auditLog').value();
  if (log.length > 5000) {
    db.set('auditLog', log.slice(log.length - 5000)).write();
  }
}

module.exports = { db, dataDir, uploadsDir, backupsDir, dbPath, addAuditLog };
