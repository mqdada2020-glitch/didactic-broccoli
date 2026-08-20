const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'insecure-default-secret-change-me';
if (SECRET === 'insecure-default-secret-change-me') {
  console.warn('تحذير: لم يتم تحديد JWT_SECRET في ملف .env — يجب تعيين قيمة سرية قبل الاستخدام الفعلي.');
}

function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: '12h' });
}

function authMiddleware(req, res, next) {
  const token = req.cookies && req.cookies.token;
  if (!token) return res.status(401).json({ error: 'الرجاء تسجيل الدخول' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'انتهت صلاحية الجلسة، الرجاء تسجيل الدخول مجددًا' });
  }
}

// أي حساب إداري (مسؤول رئيسي أو مشرف) - الاستخدام اليومي: طلاب، مخالفات، تقارير
function requireStaff(req, res, next) {
  if (!req.user || (req.user.role !== 'super_admin' && req.user.role !== 'supervisor')) {
    return res.status(403).json({ error: 'هذه العملية متاحة لفريق الإدارة فقط' });
  }
  next();
}

// المسؤول الرئيسي فقط - الإعدادات الهيكلية: المعلمون، الفصول، أنواع المخالفات، حسابات الإدارة
function requireSuperAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'super_admin') {
    return res.status(403).json({ error: 'هذه العملية متاحة للمسؤول الرئيسي فقط' });
  }
  next();
}

module.exports = { signToken, authMiddleware, requireStaff, requireSuperAdmin, SECRET };
