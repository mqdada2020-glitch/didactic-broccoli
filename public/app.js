/* ---------------- API helper ---------------- */
const api = {
  async req(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || 'حدث خطأ غير متوقع');
    return data;
  },
  get(url) { return this.req('GET', url); },
  post(url, body) { return this.req('POST', url, body); },
  put(url, body) { return this.req('PUT', url, body); },
  del(url) { return this.req('DELETE', url); },
  async upload(url, formData) {
    const res = await fetch(url, { method: 'POST', credentials: 'include', body: formData });
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || 'فشل رفع الملف');
    return data;
  }
};

/* ---------------- Global state ---------------- */
let session = null;
let activeTab = null;
let loginRole = 'staff';
let cache = { classes: [], students: [], teachers: [], violationTypes: [], violations: [], meritTypes: [], merits: [], reports: [], staff: [], stats: null, auditLog: [], backupStatus: null };
let editing = { section: null, id: null };
let recordKind = 'violation'; // teacher record tab: violation | merit
let logFilters = { q: '', classId: '', kind: '', from: '', to: '' };
let selectedStudentId = null;

function isSuperAdmin() { return session && session.role === 'super_admin'; }
function isStaff() { return session && (session.role === 'super_admin' || session.role === 'supervisor'); }
function isTeacher() { return session && session.role === 'teacher'; }

function showToast(msg, isErr) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

function className(id) { const c = cache.classes.find(x => x.id === id); return c ? c.name : '—'; }
function studentName(id) { const s = cache.students.find(x => x.id === id); return s ? s.name : '—'; }
function teacherName(id) { const t = cache.teachers.find(x => x.id === id); return t ? t.name : (id ? '—' : 'بدون تحديد'); }
function typeName(id) { const v = cache.violationTypes.find(x => x.id === id); return v ? v.name : '—'; }
function meritTypeName(id) { const v = cache.meritTypes.find(x => x.id === id); return v ? v.name : '—'; }
function fmtDate(iso) { try { return new Date(iso).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }); } catch (e) { return iso; } }
function fmtDateTime(iso) { try { return new Date(iso).toLocaleString('ar-EG'); } catch (e) { return iso; } }
function toDateInputValue(iso) { try { return new Date(iso).toISOString().slice(0, 10); } catch (e) { return ''; } }
function flagClass(n) { if (n >= 3) return 'flag3'; if (n === 2) return 'flag2'; return 'flag1'; }
function occurrenceCount(studentId, typeId, uptoIso) {
  return cache.violations.filter(v => v.studentId === studentId && v.typeId === typeId && (!uptoIso || v.date <= uptoIso)).length;
}
function esc(str) { return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c])); }
function roleLabel(r) { return r === 'super_admin' ? 'مسؤول رئيسي' : r === 'supervisor' ? 'مشرف' : 'معلم'; }

/* ---------------- Bootstrap ---------------- */
async function init() {
  try {
    session = await api.get('/api/auth/me');
    activeTab = defaultTab();
    await loadAllForRole();
  } catch (e) { session = null; }
  render();
}
function defaultTab() {
  if (isTeacher()) return 'record';
  return 'classes';
}
async function loadAllForRole() {
  if (isStaff()) {
    const calls = [
      api.get('/api/classes'), api.get('/api/students'), api.get('/api/violation-types'),
      api.get('/api/violations'), api.get('/api/merit-types'), api.get('/api/merits'),
      api.get('/api/reports/repeat-offenders'), api.get('/api/reports/statistics'), api.get('/api/reports/audit-log')
    ];
    const [classes, students, types, violations, meritTypes, merits, reports, stats, auditLog] = await Promise.all(calls);
    cache.classes = classes; cache.students = students; cache.violationTypes = types; cache.violations = violations;
    cache.meritTypes = meritTypes; cache.merits = merits; cache.reports = reports; cache.stats = stats; cache.auditLog = auditLog;
    if (isSuperAdmin()) {
      const [teachers, staff, backupStatus] = await Promise.all([api.get('/api/teachers'), api.get('/api/staff'), api.get('/api/backup/status')]);
      cache.teachers = teachers; cache.staff = staff; cache.backupStatus = backupStatus;
    } else {
      cache.teachers = [];
    }
  } else {
    const [classes, students, types, violations, meritTypes, merits] = await Promise.all([
      api.get('/api/classes'), api.get('/api/students'), api.get('/api/violation-types'),
      api.get('/api/violations'), api.get('/api/merit-types'), api.get('/api/merits')
    ]);
    cache.classes = classes; cache.students = students; cache.violationTypes = types; cache.violations = violations;
    cache.meritTypes = meritTypes; cache.merits = merits;
  }
}
async function refresh() { try { await loadAllForRole(); } catch (e) { showToast(e.message, true); } renderMain(); }

/* ---------------- Render shell ---------------- */
function render() {
  const app = document.getElementById('app');
  app.innerHTML = session ? renderShell() : renderGate();
  if (session) attachRecordClassHandler();
}
function renderGate() {
  return `
  <header class="topbar"><div class="brand"><div class="mark">📋 سجلّ</div><div class="sub">نظام رصد المخالفات السلوكية</div></div></header>
  <div class="gate">
    <h2>تسجيل الدخول</h2>
    <div class="roles">
      <button class="role-btn ${loginRole==='staff'?'active':''}" onclick="setLoginRole('staff')">👤 إدارة (مسؤول/مشرف)</button>
      <button class="role-btn ${loginRole==='teacher'?'active':''}" onclick="setLoginRole('teacher')">🍎 معلم</button>
    </div>
    <div id="loginError"></div>
    <label>اسم المستخدم</label><input id="loginUsername" placeholder="${loginRole==='staff'?'admin':'اسم المستخدم الخاص بك'}">
    <label>كلمة المرور</label><input id="loginPassword" type="password" placeholder="••••••••">
    <div style="margin-top:16px;"><button class="btn" style="width:100%;" onclick="doLogin()">دخول</button></div>
    ${loginRole==='staff' ? '<p class="hint">عند أول تشغيل: admin / admin123 (غيّرها فورًا)</p>' : '<p class="hint">استخدم البيانات التي أنشأها لك المسؤول</p>'}
  </div>`;
}
function setLoginRole(r) { loginRole = r; render(); }
async function doLogin() {
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  const errBox = document.getElementById('loginError');
  errBox.innerHTML = '';
  if (!username || !password) { errBox.innerHTML = '<div class="error-box">أدخل اسم المستخدم وكلمة المرور</div>'; return; }
  try {
    session = await api.post('/api/auth/login', { username, password, role: loginRole });
    activeTab = defaultTab();
    await loadAllForRole();
    render();
  } catch (e) { errBox.innerHTML = `<div class="error-box">${esc(e.message)}</div>`; }
}
async function logout() { try { await api.post('/api/auth/logout'); } catch (e) {} session = null; render(); }

function tabsForRole() {
  if (isSuperAdmin()) return [
    ['classes','الفصول'], ['students','الطلاب'], ['teachers','المعلمون'], ['types','الأنواع والعقوبات'],
    ['log','السجل الكامل'], ['reports','تقارير التكرار'], ['statistics','الإحصائيات'],
    ['auditlog','سجل التدقيق'], ['staffmgmt','الإدارة والصلاحيات'], ['settings','الإعدادات']
  ];
  if (session && session.role === 'supervisor') return [
    ['classes','الفصول'], ['students','الطلاب'], ['types','الأنواع والعقوبات'],
    ['log','السجل الكامل'], ['reports','تقارير التكرار'], ['statistics','الإحصائيات'],
    ['auditlog','سجل التدقيق'], ['settings','الإعدادات']
  ];
  return [['record','تسجيل'], ['mylog','سجلّي']];
}

function renderShell() {
  const tabs = tabsForRole();
  if (!activeTab || (activeTab !== 'studentProfile' && !tabs.find(t => t[0] === activeTab))) activeTab = tabs[0][0];
  return `
  <header class="topbar no-print">
    <div class="brand"><div class="mark">📋 سجلّ</div><div class="sub">نظام رصد المخالفات السلوكية</div></div>
    <div class="who"><span>${isTeacher()?'🍎':'👤'} ${esc(session.name)} <span class="role-tag ${session.role==='supervisor'?'supervisor':''}">${roleLabel(session.role)}</span></span><button onclick="logout()">تسجيل خروج</button></div>
  </header>
  <div class="layout">
    <nav class="side no-print">${tabs.map(([k,l]) => `<button class="${activeTab===k?'active':''}" onclick="goTab('${k}')">${l}</button>`).join('')}</nav>
    <main id="mainArea">${renderTab()}</main>
  </div>`;
}
function goTab(k) { activeTab = k; editing = { section: null, id: null }; selectedStudentId = null; renderMain(); }
function renderMain() { const el = document.getElementById('mainArea'); if (el) { el.innerHTML = renderTab(); attachRecordClassHandler(); } }

function renderTab() {
  if (activeTab === 'studentProfile') return tabStudentProfile();
  if (isTeacher()) {
    return activeTab === 'record' ? tabRecord() : tabMyLog();
  }
  switch (activeTab) {
    case 'classes': return tabClasses();
    case 'students': return tabStudents();
    case 'teachers': return tabTeachers();
    case 'types': return tabTypes();
    case 'log': return tabLog();
    case 'reports': return tabReports();
    case 'statistics': return tabStatistics();
    case 'auditlog': return tabAuditLog();
    case 'staffmgmt': return tabStaffMgmt();
    case 'settings': return tabSettings();
  }
  return '';
}

/* ---------------- CLASSES ---------------- */
function tabClasses() {
  const editable = isSuperAdmin();
  return `
  <h1 class="page-title">الفصول الدراسية</h1>
  <p class="page-desc">${editable ? 'أضف الفصول أو عدّل أسماءها أو احذفها.' : 'عرض فقط — إدارة الفصول متاحة للمسؤول الرئيسي.'}</p>
  ${editable ? `
  <div class="card"><h3>إضافة فصل جديد</h3>
    <div class="row"><div><input id="newClassName" placeholder="مثال: الصف الأول - أ"></div>
    <div style="flex:0 0 auto;"><button class="btn" onclick="addClass()">إضافة</button></div></div>
  </div>` : ''}
  <div class="card">
    <h3>الفصول الحالية (${cache.classes.length})</h3>
    ${cache.classes.length === 0 ? '<div class="empty">لا توجد فصول بعد</div>' : `
    <table><thead><tr><th>اسم الفصل</th><th>عدد الطلاب</th>${editable?'<th></th>':''}</tr></thead><tbody>
      ${cache.classes.map(c => editing.section === 'classes' && editing.id === c.id ? `
        <tr class="edit-row"><td colspan="3"><div class="row">
          <div><input id="editClassName" value="${esc(c.name)}"></div>
          <div class="inline-actions" style="flex:0 0 auto;"><button class="btn sm" onclick="saveClass('${c.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>
        </div></td></tr>` : `
        <tr><td>${esc(c.name)}</td><td>${cache.students.filter(s => s.classId === c.id).length}</td>
        ${editable ? `<td class="inline-actions"><button class="btn secondary sm" onclick="startEdit('classes','${c.id}')">تعديل</button><button class="btn danger sm" onclick="deleteClass('${c.id}')">حذف</button></td>` : ''}
        </tr>`).join('')}
    </tbody></table>`}
  </div>`;
}
async function addClass() {
  const name = document.getElementById('newClassName').value.trim();
  if (!name) return showToast('اكتب اسم الفصل', true);
  try { await api.post('/api/classes', { name }); await refresh(); showToast('تمت إضافة الفصل'); } catch (e) { showToast(e.message, true); }
}
function startEdit(section, id) { editing = { section, id }; renderMain(); }
function cancelEdit() { editing = { section: null, id: null }; renderMain(); }
async function saveClass(id) {
  const name = document.getElementById('editClassName').value.trim();
  if (!name) return showToast('اكتب اسم الفصل', true);
  try { await api.put('/api/classes/' + id, { name }); editing = {}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function deleteClass(id) {
  if (!confirm('حذف الفصل سيُبقي الطلاب بدون فصل. هل أنت متأكد؟')) return;
  try { await api.del('/api/classes/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- STUDENTS ---------------- */
function tabStudents() {
  return `
  <h1 class="page-title">الطلاب</h1>
  <p class="page-desc">أضف الطلاب فرديًا أو استوردهم دفعة واحدة، وعدّل بياناتهم، واعرض ملف كل طالب الكامل.</p>
  <div class="card"><h3>إضافة طالب واحد</h3>
    <div class="row">
      <div><input id="newStudentName" placeholder="اسم الطالب"></div>
      <div><select id="newStudentClass"><option value="">بدون فصل</option>${cache.classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
      <div><input id="newStudentParentEmail" placeholder="بريد ولي الأمر (اختياري)"></div>
      <div style="flex:0 0 auto;"><button class="btn" onclick="addStudent()">إضافة</button></div>
    </div>
  </div>
  <div class="card"><h3>استيراد قائمة طلاب</h3>
    <label>الفصل المستهدف</label>
    <select id="importClass">${cache.classes.length===0?'<option value="">أضف فصلًا أولًا</option>':cache.classes.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
    <label>أسماء الطلاب (اسم واحد في كل سطر)</label>
    <textarea id="importNames" rows="5" placeholder="أحمد محمد&#10;سارة علي"></textarea>
    <div style="margin-top:10px;"><button class="btn secondary" ${cache.classes.length===0?'disabled':''} onclick="importStudents()">استيراد الأسماء</button></div>
  </div>
  <div class="card"><h3>قائمة الطلاب (${cache.students.length})</h3>
    ${cache.students.length===0?'<div class="empty">لا يوجد طلاب بعد</div>':`
    <table><thead><tr><th>الاسم</th><th>الفصل</th><th>الرصيد</th><th></th></tr></thead><tbody>
      ${cache.students.map(s => editing.section==='students' && editing.id===s.id ? `
        <tr class="edit-row"><td colspan="4"><div class="row">
          <div><input id="editStudentName" value="${esc(s.name)}"></div>
          <div><select id="editStudentClass"><option value="">بدون فصل</option>${cache.classes.map(c=>`<option value="${c.id}" ${c.id===s.classId?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
          <div><input id="editStudentParentEmail" placeholder="بريد ولي الأمر" value="${esc(s.parentEmail||'')}"></div>
          <div><input id="editStudentParentPhone" placeholder="هاتف ولي الأمر" value="${esc(s.parentPhone||'')}"></div>
          <div class="inline-actions" style="flex:0 0 auto;"><button class="btn sm" onclick="saveStudent('${s.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>
        </div></td></tr>` : `
        <tr><td><button class="link-btn" onclick="openStudentProfile('${s.id}')">${esc(s.name)}</button></td>
        <td>${s.classId?esc(className(s.classId)):'<span class="muted">بدون فصل</span>'}</td>
        <td>${renderBalanceBadge(s.id)}</td>
        <td class="inline-actions">
          <button class="btn secondary sm" onclick="openStudentProfile('${s.id}')">الملف</button>
          <button class="btn secondary sm" onclick="startEdit('students','${s.id}')">تعديل</button>
          <button class="btn danger sm" onclick="deleteStudent('${s.id}')">حذف</button>
        </td></tr>`).join('')}
    </tbody></table>`}
  </div>`;
}
function studentBalance(id) {
  let bal = 0;
  cache.violations.filter(v => v.studentId === id).forEach(v => { const t = cache.violationTypes.find(x=>x.id===v.typeId); bal += t && Number.isFinite(t.points) ? t.points : -5; });
  cache.merits.filter(m => m.studentId === id).forEach(m => { const t = cache.meritTypes.find(x=>x.id===m.meritTypeId); bal += t && Number.isFinite(t.points) ? t.points : 5; });
  return bal;
}
function renderBalanceBadge(id) {
  const bal = studentBalance(id);
  const cls = bal > 0 ? 'pos' : bal < 0 ? 'neg' : 'zero';
  return `<span class="balance ${cls}">${bal > 0 ? '+' : ''}${bal}</span>`;
}
async function addStudent() {
  const name = document.getElementById('newStudentName').value.trim();
  const classId = document.getElementById('newStudentClass').value || null;
  const parentEmail = document.getElementById('newStudentParentEmail').value.trim();
  if (!name) return showToast('اكتب اسم الطالب', true);
  try { await api.post('/api/students', { name, classId, parentEmail }); await refresh(); showToast('تمت إضافة الطالب'); } catch (e) { showToast(e.message, true); }
}
async function importStudents() {
  const classId = document.getElementById('importClass').value;
  const raw = document.getElementById('importNames').value;
  if (!classId) return showToast('اختر الفصل المستهدف', true);
  const names = raw.split('\n').map(n=>n.trim()).filter(Boolean);
  if (names.length===0) return showToast('أدخل أسماء أولًا', true);
  try { const created = await api.post('/api/students/import', { names, classId }); await refresh(); showToast(`تم استيراد ${created.length} طالبًا`); } catch (e) { showToast(e.message, true); }
}
async function saveStudent(id) {
  const name = document.getElementById('editStudentName').value.trim();
  const classId = document.getElementById('editStudentClass').value || null;
  const parentEmail = document.getElementById('editStudentParentEmail').value.trim();
  const parentPhone = document.getElementById('editStudentParentPhone').value.trim();
  if (!name) return showToast('اكتب اسم الطالب', true);
  try { await api.put('/api/students/' + id, { name, classId, parentEmail, parentPhone }); editing={}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function deleteStudent(id) {
  if (!confirm('سيتم حذف الطالب وجميع سجلاته. متابعة؟')) return;
  try { await api.del('/api/students/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- TEACHERS (super_admin only) ---------------- */
function tabTeachers() {
  return `
  <h1 class="page-title">المعلمون</h1>
  <p class="page-desc">أضف حسابات المعلمين، وحدد الفصول المصرّح لهم برصد مخالفات/ملاحظات فيها.</p>
  <div class="card"><h3>إضافة معلم</h3>
    <div class="row">
      <div><label>الاسم</label><input id="newTeacherName" placeholder="اسم المعلم"></div>
      <div><label>اسم المستخدم</label><input id="newTeacherUsername" placeholder="مثال: t.ahmed"></div>
      <div><label>كلمة المرور</label><input id="newTeacherPassword" type="password" placeholder="6 أحرف على الأقل"></div>
    </div>
    <div style="margin-top:10px;"><button class="btn" onclick="addTeacher()">إضافة المعلم</button></div>
  </div>
  <div class="card"><h3>المعلمون الحاليون (${cache.teachers.length})</h3>
    ${cache.teachers.length===0?'<div class="empty">لا يوجد معلمون بعد</div>':cache.teachers.map(t => `
      <div style="border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:10px;">
        ${editing.section==='teachers' && editing.id===t.id ? `
          <div class="row">
            <div><label>الاسم</label><input id="editTeacherName" value="${esc(t.name)}"></div>
            <div><label>اسم المستخدم</label><input id="editTeacherUsername" value="${esc(t.username)}"></div>
            <div><label>كلمة مرور جديدة (اختياري)</label><input id="editTeacherPassword" type="password"></div>
          </div>
          <div class="inline-actions" style="margin-top:8px;"><button class="btn sm" onclick="saveTeacher('${t.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>` : `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
            <div><strong>${esc(t.name)}</strong> <span class="muted" style="font-size:12px;">(${esc(t.username)})</span></div>
            <div class="inline-actions"><button class="btn secondary sm" onclick="startEdit('teachers','${t.id}')">تعديل</button><button class="btn danger sm" onclick="deleteTeacher('${t.id}')">حذف</button></div>
          </div>`}
        <label style="margin-top:8px;">الفصول المصرّح بها</label>
        <div class="pill-list">
          ${cache.classes.length===0?'<span class="muted" style="font-size:12px;">لا توجد فصول معرّفة</span>':cache.classes.map(c=>`
            <label class="checkline"><input type="checkbox" ${((t.permissions||[]).includes(c.id))?'checked':''} onchange="togglePermission('${t.id}','${c.id}')"> ${esc(c.name)}</label>`).join('')}
        </div>
      </div>`).join('')}
  </div>`;
}
async function addTeacher() {
  const name = document.getElementById('newTeacherName').value.trim();
  const username = document.getElementById('newTeacherUsername').value.trim();
  const password = document.getElementById('newTeacherPassword').value;
  if (!name||!username||!password) return showToast('عبّئ جميع الحقول', true);
  try { await api.post('/api/teachers', { name, username, password }); await refresh(); showToast('تمت إضافة المعلم'); } catch (e) { showToast(e.message, true); }
}
async function saveTeacher(id) {
  const name = document.getElementById('editTeacherName').value.trim();
  const username = document.getElementById('editTeacherUsername').value.trim();
  const password = document.getElementById('editTeacherPassword').value;
  const body = { name, username }; if (password) body.password = password;
  try { await api.put('/api/teachers/' + id, body); editing={}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function togglePermission(teacherId, classId) {
  const t = cache.teachers.find(x=>x.id===teacherId);
  const current = t.permissions || [];
  const permissions = current.includes(classId) ? current.filter(p=>p!==classId) : [...current, classId];
  try { await api.put('/api/teachers/' + teacherId, { permissions }); await refresh(); } catch (e) { showToast(e.message, true); }
}
async function deleteTeacher(id) {
  if (!confirm('حذف هذا المعلم؟')) return;
  try { await api.del('/api/teachers/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- TYPES (violations + merits) ---------------- */
function tabTypes() {
  const editable = isSuperAdmin();
  return `
  <h1 class="page-title">أنواع المخالفات والسلوك الإيجابي والعقوبات</h1>
  <p class="page-desc">${editable ? 'لكل نوع مخالفة حدد العقوبة المتدرجة وعدد النقاط المخصومة، ولكل سلوك إيجابي حدد النقاط المضافة.' : 'عرض فقط — التعديل متاح للمسؤول الرئيسي.'}</p>

  ${editable ? `
  <div class="card"><h3>إضافة نوع مخالفة</h3>
    <label>اسم المخالفة</label><input id="newTypeName" placeholder="مثال: التأخر عن الحصة">
    <div class="row" style="margin-top:6px;">
      <div><label>الإجراء (المرة 1)</label><input id="action1" placeholder="تنبيه شفهي"></div>
      <div><label>الإجراء (المرة 2)</label><input id="action2" placeholder="إشعار ولي الأمر"></div>
      <div><label>الإجراء (المرة 3+)</label><input id="action3" placeholder="استدعاء ولي الأمر"></div>
      <div><label>نقاط الخصم</label><input id="newTypePoints" type="number" value="-5"></div>
    </div>
    <div style="margin-top:12px;"><button class="btn" onclick="addType()">إضافة النوع</button></div>
  </div>` : ''}
  <div class="card"><h3>أنواع المخالفات (${cache.violationTypes.length})</h3>
    ${cache.violationTypes.length===0?'<div class="empty">لا توجد أنواع مخالفات بعد</div>':cache.violationTypes.map(vt => `
      <div style="border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:10px;">
        ${editing.section==='types' && editing.id===vt.id ? `
          <label>اسم المخالفة</label><input id="editTypeName" value="${esc(vt.name)}">
          <div class="row" style="margin-top:6px;">
            <div><label>المرة 1</label><input id="editAction1" value="${esc(vt.actions[1]||'')}"></div>
            <div><label>المرة 2</label><input id="editAction2" value="${esc(vt.actions[2]||'')}"></div>
            <div><label>المرة 3+</label><input id="editAction3" value="${esc(vt.actions[3]||'')}"></div>
            <div><label>نقاط الخصم</label><input id="editTypePoints" type="number" value="${vt.points!==undefined?vt.points:-5}"></div>
          </div>
          <div class="inline-actions" style="margin-top:8px;"><button class="btn sm" onclick="saveType('${vt.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>` : `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${esc(vt.name)}</strong>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="balance neg">${vt.points!==undefined?vt.points:-5} نقطة</span>
              ${editable?`<div class="inline-actions"><button class="btn secondary sm" onclick="startEdit('types','${vt.id}')">تعديل</button><button class="btn danger sm" onclick="deleteType('${vt.id}')">حذف</button></div>`:''}
            </div>
          </div>
          <div class="ladder">
            <div class="step s1"><small>المرة 1</small>${esc(vt.actions[1]||'—')}</div>
            <div class="step s2"><small>المرة 2</small>${esc(vt.actions[2]||'—')}</div>
            <div class="step s3"><small>المرة 3+</small>${esc(vt.actions[3]||'—')}</div>
          </div>`}
      </div>`).join('')}
  </div>

  ${editable ? `
  <div class="card"><h3>إضافة نوع سلوك إيجابي</h3>
    <div class="row">
      <div><input id="newMeritName" placeholder="مثال: مشاركة صفية متميزة"></div>
      <div><input id="newMeritPoints" type="number" value="5" placeholder="النقاط المضافة"></div>
      <div style="flex:0 0 auto;"><button class="btn" onclick="addMeritType()">إضافة</button></div>
    </div>
  </div>` : ''}
  <div class="card"><h3>أنواع السلوك الإيجابي (${cache.meritTypes.length})</h3>
    ${cache.meritTypes.length===0?'<div class="empty">لا توجد أنواع بعد</div>':`
    <table><thead><tr><th>الاسم</th><th>النقاط</th>${editable?'<th></th>':''}</tr></thead><tbody>
      ${cache.meritTypes.map(mt => editing.section==='meritTypes' && editing.id===mt.id ? `
        <tr class="edit-row"><td colspan="3"><div class="row">
          <div><input id="editMeritName" value="${esc(mt.name)}"></div>
          <div><input id="editMeritPoints" type="number" value="${mt.points}"></div>
          <div class="inline-actions" style="flex:0 0 auto;"><button class="btn sm" onclick="saveMeritType('${mt.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>
        </div></td></tr>` : `
        <tr><td>${esc(mt.name)}</td><td><span class="balance pos">+${mt.points}</span></td>
        ${editable?`<td class="inline-actions"><button class="btn secondary sm" onclick="startEdit('meritTypes','${mt.id}')">تعديل</button><button class="btn danger sm" onclick="deleteMeritType('${mt.id}')">حذف</button></td>`:''}
        </tr>`).join('')}
    </tbody></table>`}
  </div>`;
}
async function addType() {
  const name = document.getElementById('newTypeName').value.trim();
  if (!name) return showToast('اكتب اسم نوع المخالفة', true);
  const actions = { 1: document.getElementById('action1').value.trim(), 2: document.getElementById('action2').value.trim(), 3: document.getElementById('action3').value.trim() };
  const points = Number(document.getElementById('newTypePoints').value) || -5;
  try { await api.post('/api/violation-types', { name, actions, points }); await refresh(); showToast('تمت الإضافة'); } catch (e) { showToast(e.message, true); }
}
async function saveType(id) {
  const name = document.getElementById('editTypeName').value.trim();
  const actions = { 1: document.getElementById('editAction1').value.trim(), 2: document.getElementById('editAction2').value.trim(), 3: document.getElementById('editAction3').value.trim() };
  const points = Number(document.getElementById('editTypePoints').value);
  if (!name) return showToast('اكتب اسم نوع المخالفة', true);
  try { await api.put('/api/violation-types/' + id, { name, actions, points }); editing={}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function deleteType(id) {
  if (!confirm('حذف هذا النوع سيحذف المخالفات المرتبطة به. متابعة؟')) return;
  try { await api.del('/api/violation-types/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}
async function addMeritType() {
  const name = document.getElementById('newMeritName').value.trim();
  const points = Number(document.getElementById('newMeritPoints').value) || 5;
  if (!name) return showToast('اكتب الاسم', true);
  try { await api.post('/api/merit-types', { name, points }); await refresh(); showToast('تمت الإضافة'); } catch (e) { showToast(e.message, true); }
}
async function saveMeritType(id) {
  const name = document.getElementById('editMeritName').value.trim();
  const points = Number(document.getElementById('editMeritPoints').value) || 5;
  if (!name) return showToast('اكتب الاسم', true);
  try { await api.put('/api/merit-types/' + id, { name, points }); editing={}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function deleteMeritType(id) {
  if (!confirm('حذف هذا النوع؟')) return;
  try { await api.del('/api/merit-types/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- UNIFIED LOG (violations + merits) ---------------- */
function combinedRecords() {
  const vs = cache.violations.map(v => ({ ...v, kind: 'violation' }));
  const ms = cache.merits.map(m => ({ ...m, kind: 'merit', typeId: m.meritTypeId }));
  return [...vs, ...ms];
}
function applyLogFilters(list) {
  return list.filter(r => {
    if (logFilters.kind && r.kind !== logFilters.kind) return false;
    if (logFilters.classId) {
      const s = cache.students.find(x => x.id === r.studentId);
      if (!s || s.classId !== logFilters.classId) return false;
    }
    if (logFilters.q) {
      const name = studentName(r.studentId).toLowerCase();
      if (!name.includes(logFilters.q.toLowerCase())) return false;
    }
    if (logFilters.from && r.date < logFilters.from) return false;
    if (logFilters.to && r.date > (logFilters.to + 'T23:59:59')) return false;
    return true;
  });
}
function tabLog() {
  const all = applyLogFilters(combinedRecords()).sort((a,b) => b.date.localeCompare(a.date));
  return `
  <h1 class="page-title">السجل الكامل</h1>
  <p class="page-desc no-print">جميع المخالفات والملاحظات الإيجابية المسجلة — قابلة للبحث والفلترة، ويمكن التعديل والحذف والإضافة اليدوية والطباعة.</p>

  <div class="card no-print">
    <h3>تسجيل يدوي</h3>
    <div class="tabs-toggle" style="max-width:340px;">
      <button class="${recordKind==='violation'?'active':''}" onclick="setRecordKind('violation')">مخالفة</button>
      <button class="${recordKind==='merit'?'active':''}" onclick="setRecordKind('merit')">سلوك إيجابي</button>
    </div>
    <div class="row">
      <div><label>الطالب</label><select id="manStudent">${cache.students.map(s=>`<option value="${s.id}">${esc(s.name)} — ${s.classId?esc(className(s.classId)):'بدون فصل'}</option>`).join('')}</select></div>
      <div><label>النوع</label><select id="manType">${recordKind==='violation' ? cache.violationTypes.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('') : cache.meritTypes.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select></div>
      <div><label>المعلم (اختياري)</label><select id="manTeacher"><option value="">بدون تحديد</option>${cache.teachers.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>
      <div><label>التاريخ</label><input id="manDate" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
    </div>
    <label>ملاحظة (اختياري)</label><textarea id="manNote" rows="2"></textarea>
    <label>إرفاق مستند/صورة (اختياري، مخالفات فقط)</label><input id="manAttachment" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">
    <div style="margin-top:10px;"><button class="btn" onclick="addManualRecord()">تسجيل</button></div>
  </div>

  <div class="card no-print">
    <h3>فلترة وبحث</h3>
    <div class="filters">
      <div><label>بحث باسم الطالب</label><input id="filterQ" value="${esc(logFilters.q)}" oninput="setLogFilter('q', this.value)"></div>
      <div><label>الفصل</label><select id="filterClass" onchange="setLogFilter('classId', this.value)"><option value="">الكل</option>${cache.classes.map(c=>`<option value="${c.id}" ${logFilters.classId===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label>النوع</label><select id="filterKind" onchange="setLogFilter('kind', this.value)"><option value="">الكل</option><option value="violation" ${logFilters.kind==='violation'?'selected':''}>مخالفات فقط</option><option value="merit" ${logFilters.kind==='merit'?'selected':''}>سلوك إيجابي فقط</option></select></div>
      <div><label>من تاريخ</label><input type="date" value="${logFilters.from}" onchange="setLogFilter('from', this.value)"></div>
      <div><label>إلى تاريخ</label><input type="date" value="${logFilters.to}" onchange="setLogFilter('to', this.value)"></div>
    </div>
    <button class="btn secondary sm" onclick="window.print()">🖶 طباعة / حفظ PDF</button>
  </div>

  <div class="card">
    <h3>النتائج (${all.length})</h3>
    ${all.length===0?'<div class="empty">لا توجد سجلات مطابقة</div>':`
    <table><thead><tr><th>النوع</th><th>الطالب</th><th>الفصل</th><th>التصنيف</th><th>المرة</th><th>المعلم</th><th>التاريخ</th><th>ملاحظة</th><th class="no-print"></th></tr></thead><tbody>
      ${all.map(r => {
        const s = cache.students.find(x => x.id === r.studentId);
        const n = r.kind === 'violation' ? occurrenceCount(r.studentId, r.typeId, r.date) : null;
        const catName = r.kind === 'violation' ? typeName(r.typeId) : meritTypeName(r.typeId);
        if (editing.section === 'log' && editing.id === r.id) {
          const typeOptions = r.kind === 'violation' ? cache.violationTypes : cache.meritTypes;
          return `<tr class="edit-row"><td colspan="9"><div class="row">
            <div><label>الطالب</label><select id="editLogStudent">${cache.students.map(st=>`<option value="${st.id}" ${st.id===r.studentId?'selected':''}>${esc(st.name)}</option>`).join('')}</select></div>
            <div><label>النوع</label><select id="editLogType">${typeOptions.map(t=>`<option value="${t.id}" ${t.id===r.typeId?'selected':''}>${esc(t.name)}</option>`).join('')}</select></div>
            <div><label>المعلم</label><select id="editLogTeacher"><option value="">بدون تحديد</option>${cache.teachers.map(t=>`<option value="${t.id}" ${t.id===r.teacherId?'selected':''}>${esc(t.name)}</option>`).join('')}</select></div>
            <div><label>التاريخ</label><input id="editLogDate" type="date" value="${toDateInputValue(r.date)}"></div>
          </div>
          <label>ملاحظة</label><textarea id="editLogNote" rows="2">${esc(r.note||'')}</textarea>
          <div class="inline-actions" style="margin-top:8px;"><button class="btn sm" onclick="saveLogRecord('${r.kind}','${r.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>
          </td></tr>`;
        }
        return `<tr>
          <td><span class="kind-tag ${r.kind}">${r.kind==='violation'?'مخالفة':'إيجابي'}</span></td>
          <td><button class="link-btn" onclick="openStudentProfile('${r.studentId}')">${esc(studentName(r.studentId))}</button></td>
          <td>${s && s.classId ? esc(className(s.classId)) : '—'}</td>
          <td>${esc(catName)}</td>
          <td>${n!==null?`<span class="badge ${flagClass(n)}">${n}</span>`:'—'}</td>
          <td>${esc(teacherName(r.teacherId))}</td>
          <td>${fmtDate(r.date)}</td>
          <td class="muted">${esc(r.note||'—')}${r.attachmentPath?`<br><a class="attach-link" href="${r.attachmentPath}" target="_blank">📎 عرض المرفق</a>`:''}</td>
          <td class="inline-actions no-print">
            <button class="btn secondary sm" onclick="startEdit('log','${r.id}')">تعديل</button>
            <button class="btn danger sm" onclick="deleteLogRecord('${r.kind}','${r.id}')">حذف</button>
          </td>
        </tr>`;
      }).join('')}
    </tbody></table>`}
  </div>`;
}
function setRecordKind(k) { recordKind = k; renderMain(); }
function setLogFilter(key, val) { logFilters[key] = val; renderMain(); }
async function addManualRecord() {
  const studentId = document.getElementById('manStudent').value;
  const typeId = document.getElementById('manType').value;
  const teacherId = document.getElementById('manTeacher').value || null;
  const dateVal = document.getElementById('manDate').value;
  const note = document.getElementById('manNote').value.trim();
  const fileInput = document.getElementById('manAttachment');
  if (!studentId || !typeId) return showToast('اختر الطالب والنوع', true);
  const date = dateVal ? new Date(dateVal).toISOString() : new Date().toISOString();
  try {
    if (recordKind === 'violation') {
      const result = await api.post('/api/violations', { studentId, typeId, teacherId, date, note });
      if (fileInput && fileInput.files[0]) {
        const fd = new FormData(); fd.append('file', fileInput.files[0]);
        await api.upload('/api/violations/' + result.violation.id + '/attachment', fd);
      }
      await refresh();
      let msg = `تم التسجيل — المرة رقم ${result.occurrence}`;
      if (result.notification && !result.notification.autoSent) msg += ' — بلغ الطالب عتبة التبليغ (راجع تقارير التكرار لإشعار ولي الأمر)';
      showToast(msg);
    } else {
      await api.post('/api/merits', { studentId, meritTypeId: typeId, teacherId, date, note });
      await refresh();
      showToast('تم تسجيل السلوك الإيجابي');
    }
  } catch (e) { showToast(e.message, true); }
}
async function saveLogRecord(kind, id) {
  const studentId = document.getElementById('editLogStudent').value;
  const typeId = document.getElementById('editLogType').value;
  const teacherId = document.getElementById('editLogTeacher').value || null;
  const dateVal = document.getElementById('editLogDate').value;
  const note = document.getElementById('editLogNote').value.trim();
  const date = dateVal ? new Date(dateVal).toISOString() : undefined;
  try {
    if (kind === 'violation') await api.put('/api/violations/' + id, { studentId, typeId, teacherId, date, note });
    else await api.put('/api/merits/' + id, { studentId, meritTypeId: typeId, teacherId, date, note });
    editing = {}; await refresh(); showToast('تم الحفظ');
  } catch (e) { showToast(e.message, true); }
}
async function deleteLogRecord(kind, id) {
  if (!confirm('حذف هذا السجل؟')) return;
  try {
    if (kind === 'violation') await api.del('/api/violations/' + id);
    else await api.del('/api/merits/' + id);
    await refresh(); showToast('تم الحذف');
  } catch (e) { showToast(e.message, true); }
}

/* ---------------- STUDENT PROFILE ---------------- */
function openStudentProfile(id) { selectedStudentId = id; activeTab = 'studentProfile'; renderMain(); }
function tabStudentProfile() {
  const s = cache.students.find(x => x.id === selectedStudentId);
  if (!s) return '<div class="card"><div class="empty">الطالب غير موجود</div></div>';
  const violations = cache.violations.filter(v => v.studentId === s.id).sort((a,b)=>b.date.localeCompare(a.date));
  const merits = cache.merits.filter(m => m.studentId === s.id).sort((a,b)=>b.date.localeCompare(a.date));
  const bal = studentBalance(s.id);
  const balCls = bal > 0 ? 'pos' : bal < 0 ? 'neg' : 'zero';

  return `
  <button class="btn secondary sm no-print" style="margin-bottom:14px;" onclick="goTab('students')">→ رجوع لقائمة الطلاب</button>
  <div class="profile-header">
    <div>
      <h1 class="page-title">${esc(s.name)}</h1>
      <p class="page-desc">${s.classId?esc(className(s.classId)):'بدون فصل'} ${s.parentEmail?`— بريد ولي الأمر: ${esc(s.parentEmail)}`:''} ${s.parentPhone?`— هاتف: ${esc(s.parentPhone)}`:''}</p>
    </div>
    <div style="text-align:left;">
      <div class="balance ${balCls}" style="font-size:22px;">${bal>0?'+':''}${bal}</div>
      <div class="muted" style="font-size:12px;">الرصيد السلوكي</div>
    </div>
  </div>
  <button class="btn secondary sm no-print" onclick="window.print()">🖶 طباعة ملف الطالب</button>

  <div class="card">
    <h3>المخالفات (${violations.length})</h3>
    ${violations.length===0?'<div class="empty">لا توجد مخالفات مسجلة</div>':`
    <table><thead><tr><th>النوع</th><th>المرة</th><th>المعلم</th><th>التاريخ</th><th>ملاحظة</th></tr></thead><tbody>
      ${violations.map(v => `<tr><td>${esc(typeName(v.typeId))}</td><td><span class="badge ${flagClass(occurrenceCount(s.id,v.typeId,v.date))}">${occurrenceCount(s.id,v.typeId,v.date)}</span></td><td>${esc(teacherName(v.teacherId))}</td><td>${fmtDate(v.date)}</td><td class="muted">${esc(v.note||'—')}</td></tr>`).join('')}
    </tbody></table>`}
  </div>
  <div class="card">
    <h3>السلوك الإيجابي (${merits.length})</h3>
    ${merits.length===0?'<div class="empty">لا توجد ملاحظات إيجابية مسجلة</div>':`
    <table><thead><tr><th>النوع</th><th>المعلم</th><th>التاريخ</th><th>ملاحظة</th></tr></thead><tbody>
      ${merits.map(m => `<tr><td>${esc(meritTypeName(m.meritTypeId))}</td><td>${esc(teacherName(m.teacherId))}</td><td>${fmtDate(m.date)}</td><td class="muted">${esc(m.note||'—')}</td></tr>`).join('')}
    </tbody></table>`}
  </div>`;
}

/* ---------------- REPORTS ---------------- */
function tabReports() {
  const repeats = cache.reports || [];
  return `
  <h1 class="page-title">تقارير التكرار</h1>
  <p class="page-desc no-print">تظهر هنا تلقائيًا حالات الطلاب الذين كرروا نفس نوع المخالفة 3 مرات فأكثر.</p>
  <button class="btn secondary sm no-print" style="margin-bottom:14px;" onclick="window.print()">🖶 طباعة كل التقارير</button>
  ${repeats.length===0?'<div class="card"><div class="empty">لا توجد حالات تكرار (3 مرات فأكثر) حتى الآن</div></div>':
    repeats.map(r => {
      const s = cache.students.find(x=>x.id===r.studentId);
      const vt = cache.violationTypes.find(x=>x.id===r.typeId);
      const action3 = vt && vt.actions[3] ? vt.actions[3] : 'لم يُحدَّد إجراء';
      return `<div class="report-block">
        <h4>⚠ <button class="link-btn" onclick="openStudentProfile('${r.studentId}')">${esc(studentName(r.studentId))}</button> <span class="muted" style="font-weight:400;">— ${s && s.classId?esc(className(s.classId)):'بدون فصل'}</span></h4>
        <div style="margin-bottom:8px;"><span class="badge flag3">${r.count} مرات</span> <span style="font-size:13px;"> نوع المخالفة: <strong>${esc(typeName(r.typeId))}</strong></span></div>
        <table><thead><tr><th>#</th><th>التاريخ</th><th>المعلم المُبلِّغ</th><th>ملاحظة</th></tr></thead><tbody>
          ${r.list.map((v,i)=>`<tr><td>${i+1}</td><td>${fmtDate(v.date)}</td><td>${esc(teacherName(v.teacherId))}</td><td class="muted">${esc(v.note||'—')}</td></tr>`).join('')}
        </tbody></table>
        <div style="margin-top:10px;font-size:13px;background:#FBEAE7;border-radius:6px;padding:8px 10px;">الإجراء المقرر عند التكرار: <strong>${esc(action3)}</strong></div>
        ${s && s.parentEmail ? `<div class="no-print" style="margin-top:8px;"><a class="btn secondary sm" href="mailto:${esc(s.parentEmail)}?subject=${encodeURIComponent('إشعار بشأن تكرار مخالفة سلوكية - ' + s.name)}&body=${encodeURIComponent('عزيزي ولي أمر الطالب/ة ' + s.name + '،\\n\\nنحيطكم علمًا بتكرار مخالفة "' + (vt?vt.name:'') + '" لعدد ' + r.count + ' مرات.\\nالإجراء المتخذ: ' + action3 + '\\n\\nمع التحية، إدارة شؤون الطلاب')}">✉ إرسال إشعار لولي الأمر</a></div>` : ''}
      </div>`;
    }).join('')}`;
}

/* ---------------- STATISTICS ---------------- */
function tabStatistics() {
  const stats = cache.stats;
  if (!stats) return '<div class="card"><div class="empty">جارِ التحميل...</div></div>';
  const maxType = Math.max(1, ...stats.byType.map(x=>x.count));
  const maxClass = Math.max(1, ...stats.byClass.map(x=>x.count));
  const maxMonth = Math.max(1, ...stats.byMonth.map(x=>x.count));
  return `
  <h1 class="page-title">لوحة الإحصائيات</h1>
  <p class="page-desc">نظرة عامة على المخالفات المسجلة في النظام.</p>
  <div class="stat-cards">
    <div class="stat-card"><div class="num">${stats.totalViolations}</div><div class="lbl">إجمالي المخالفات</div></div>
    <div class="stat-card"><div class="num">${stats.totalStudents}</div><div class="lbl">عدد الطلاب</div></div>
    <div class="stat-card"><div class="num">${stats.totalClasses}</div><div class="lbl">عدد الفصول</div></div>
  </div>
  <div class="card"><h3>الأكثر تكرارًا حسب نوع المخالفة</h3>
    ${stats.byType.length===0?'<div class="empty">لا توجد بيانات بعد</div>':stats.byType.map(t=>`
      <div class="stat-bar-row"><div class="label">${esc(t.name)}</div><div class="track"><div class="fill" style="width:${(t.count/maxType*100).toFixed(0)}%;"></div></div><div class="count">${t.count}</div></div>`).join('')}
  </div>
  <div class="card"><h3>حسب الفصل</h3>
    ${stats.byClass.length===0?'<div class="empty">لا توجد بيانات بعد</div>':stats.byClass.map(c=>`
      <div class="stat-bar-row"><div class="label">${esc(c.name)}</div><div class="track"><div class="fill" style="width:${(c.count/maxClass*100).toFixed(0)}%;"></div></div><div class="count">${c.count}</div></div>`).join('')}
  </div>
  <div class="card"><h3>الاتجاه الشهري</h3>
    ${stats.byMonth.length===0?'<div class="empty">لا توجد بيانات بعد</div>':stats.byMonth.map(m=>`
      <div class="stat-bar-row"><div class="label">${m.month}</div><div class="track"><div class="fill" style="width:${(m.count/maxMonth*100).toFixed(0)}%;"></div></div><div class="count">${m.count}</div></div>`).join('')}
  </div>`;
}

/* ---------------- AUDIT LOG ---------------- */
function tabAuditLog() {
  const log = cache.auditLog || [];
  return `
  <h1 class="page-title">سجل التدقيق</h1>
  <p class="page-desc">من قام بأي عملية إضافة أو تعديل أو حذف، ومتى (آخر 500 عملية).</p>
  <div class="card">
    ${log.length===0?'<div class="empty">لا يوجد نشاط مسجل بعد</div>':`
    <table><thead><tr><th>الوقت</th><th>القائم بالعملية</th><th>الصفة</th><th>العملية</th><th>التفاصيل</th></tr></thead><tbody>
      ${log.map(e => `<tr><td>${fmtDateTime(e.timestamp)}</td><td>${esc(e.actorName||'—')}</td><td>${esc(roleLabel(e.actorType))}</td><td>${esc(actionLabel(e.action))}</td><td class="muted">${esc(e.summary||'')}</td></tr>`).join('')}
    </tbody></table>`}
  </div>`;
}
function actionLabel(a) {
  return { create:'إضافة', update:'تعديل', delete:'حذف', import:'استيراد', login:'دخول', attach:'إرفاق ملف', notify:'إشعار' }[a] || a;
}

/* ---------------- STAFF MANAGEMENT (super_admin only) ---------------- */
function tabStaffMgmt() {
  return `
  <h1 class="page-title">الإدارة والصلاحيات</h1>
  <p class="page-desc">أضف حسابات إدارية إضافية: "مسؤول رئيسي" بصلاحية كاملة، أو "مشرف" بصلاحية محدودة (لا يدير المعلمين أو الإعدادات الهيكلية).</p>
  <div class="card"><h3>إضافة حساب إداري</h3>
    <div class="row">
      <div><label>الاسم</label><input id="newStaffName" placeholder="الاسم الكامل"></div>
      <div><label>اسم المستخدم</label><input id="newStaffUsername" placeholder="مثال: sara.admin"></div>
      <div><label>كلمة المرور</label><input id="newStaffPassword" type="password" placeholder="6 أحرف على الأقل"></div>
      <div><label>الصلاحية</label><select id="newStaffRole"><option value="supervisor">مشرف (صلاحية محدودة)</option><option value="super_admin">مسؤول رئيسي (كامل)</option></select></div>
    </div>
    <div style="margin-top:10px;"><button class="btn" onclick="addStaff()">إضافة</button></div>
  </div>
  <div class="card"><h3>الحسابات الحالية (${cache.staff.length})</h3>
    ${cache.staff.map(p => editing.section==='staff' && editing.id===p.id ? `
      <div style="border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:10px;">
        <div class="row">
          <div><label>الاسم</label><input id="editStaffName" value="${esc(p.name)}"></div>
          <div><label>اسم المستخدم</label><input id="editStaffUsername" value="${esc(p.username)}"></div>
          <div><label>كلمة مرور جديدة (اختياري)</label><input id="editStaffPassword" type="password"></div>
          <div><label>الصلاحية</label><select id="editStaffRole"><option value="supervisor" ${p.role==='supervisor'?'selected':''}>مشرف</option><option value="super_admin" ${p.role==='super_admin'?'selected':''}>مسؤول رئيسي</option></select></div>
        </div>
        <div class="inline-actions" style="margin-top:8px;"><button class="btn sm" onclick="saveStaff('${p.id}')">حفظ</button><button class="btn secondary sm" onclick="cancelEdit()">إلغاء</button></div>
      </div>` : `
      <div style="display:flex;justify-content:space-between;align-items:center;border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
        <div><strong>${esc(p.name)}</strong> <span class="role-tag ${p.role==='supervisor'?'supervisor':''}">${roleLabel(p.role)}</span> <span class="muted" style="font-size:12px;">(${esc(p.username)})</span></div>
        <div class="inline-actions">
          <button class="btn secondary sm" onclick="startEdit('staff','${p.id}')">تعديل</button>
          ${p.id!==session.staffId?`<button class="btn danger sm" onclick="deleteStaff('${p.id}')">حذف</button>`:'<span class="muted" style="font-size:12px;">(حسابك)</span>'}
        </div>
      </div>`).join('')}
  </div>`;
}
async function addStaff() {
  const name = document.getElementById('newStaffName').value.trim();
  const username = document.getElementById('newStaffUsername').value.trim();
  const password = document.getElementById('newStaffPassword').value;
  const role = document.getElementById('newStaffRole').value;
  if (!name||!username||!password) return showToast('عبّئ جميع الحقول', true);
  try { await api.post('/api/staff', { name, username, password, role }); await refresh(); showToast('تمت الإضافة'); } catch (e) { showToast(e.message, true); }
}
async function saveStaff(id) {
  const name = document.getElementById('editStaffName').value.trim();
  const username = document.getElementById('editStaffUsername').value.trim();
  const password = document.getElementById('editStaffPassword').value;
  const role = document.getElementById('editStaffRole').value;
  const body = { name, username, role }; if (password) body.password = password;
  try { await api.put('/api/staff/' + id, body); editing={}; await refresh(); showToast('تم الحفظ'); } catch (e) { showToast(e.message, true); }
}
async function deleteStaff(id) {
  if (!confirm('حذف هذا الحساب الإداري؟')) return;
  try { await api.del('/api/staff/' + id); await refresh(); showToast('تم الحذف'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- SETTINGS (password + backup) ---------------- */
function tabSettings() {
  return `
  <h1 class="page-title">الإعدادات</h1>
  <div class="card"><h3>تغيير كلمة المرور</h3>
    <label>كلمة المرور الحالية</label><input id="curPass" type="password">
    <label>كلمة المرور الجديدة</label><input id="newPass" type="password" placeholder="6 أحرف على الأقل">
    <div style="margin-top:12px;"><button class="btn" onclick="changePassword()">تحديث كلمة المرور</button></div>
  </div>
  ${isSuperAdmin() ? `
  <div class="card"><h3>النسخ الاحتياطي</h3>
    <p class="page-desc">يأخذ النظام نسخة احتياطية تلقائية كل 24 ساعة، ويحتفظ بآخر 30 نسخة.</p>
    <p>آخر نسخة احتياطية: <strong>${cache.backupStatus && cache.backupStatus.lastBackupAt ? fmtDateTime(cache.backupStatus.lastBackupAt) : 'لم تُؤخذ بعد'}</strong></p>
    <div class="inline-actions">
      <button class="btn secondary sm" onclick="runBackupNow()">أخذ نسخة الآن</button>
      <a class="btn secondary sm" href="/api/backup/download">⬇ تنزيل نسخة كاملة الآن</a>
    </div>
  </div>` : ''}`;
}
async function changePassword() {
  const currentPassword = document.getElementById('curPass').value;
  const newPassword = document.getElementById('newPass').value;
  if (!currentPassword || !newPassword) return showToast('عبّئ الحقلين', true);
  try {
    await api.post('/api/auth/change-password', { currentPassword, newPassword });
    showToast('تم تحديث كلمة المرور');
    document.getElementById('curPass').value=''; document.getElementById('newPass').value='';
  } catch (e) { showToast(e.message, true); }
}
async function runBackupNow() {
  try { await api.post('/api/backup/run'); await refresh(); showToast('تم أخذ نسخة احتياطية'); } catch (e) { showToast(e.message, true); }
}

/* ---------------- TEACHER: record (violation or merit) ---------------- */
function tabRecord() {
  const allowedClassIds = session.permissions || [];
  const allowedClasses = cache.classes.filter(c => allowedClassIds.includes(c.id));
  return `
  <h1 class="page-title">تسجيل</h1>
  <div class="tabs-toggle" style="max-width:340px;">
    <button class="${recordKind==='violation'?'active':''}" onclick="setRecordKind('violation')">تسجيل مخالفة</button>
    <button class="${recordKind==='merit'?'active':''}" onclick="setRecordKind('merit')">تسجيل سلوك إيجابي</button>
  </div>
  ${allowedClasses.length===0?'<div class="card"><div class="empty">لا توجد لديك فصول مصرّح بها بعد. تواصل مع المسؤول.</div></div>':`
  <div class="card">
    <label>الفصل</label><select id="recClass">${allowedClasses.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
    <label>الطالب</label><select id="recStudent"></select>
    <label>النوع</label>
    <select id="recType">${recordKind==='violation' ? (cache.violationTypes.length===0?'<option value="">لا توجد أنواع معرّفة</option>':cache.violationTypes.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')) : (cache.meritTypes.length===0?'<option value="">لا توجد أنواع معرّفة</option>':cache.meritTypes.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join(''))}</select>
    <label>ملاحظة (اختياري)</label><textarea id="recNote" rows="2"></textarea>
    ${recordKind==='violation' ? '<label>إرفاق صورة/مستند (اختياري)</label><input id="recAttachment" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf">' : ''}
    <div style="margin-top:12px;"><button class="btn" onclick="submitTeacherRecord()">تسجيل</button></div>
  </div>`}`;
}
function attachRecordClassHandler() {
  const sel = document.getElementById('recClass');
  if (sel && !sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.addEventListener('change', onRecordClassChange);
    if (isTeacher()) onRecordClassChange();
  }
}
function onRecordClassChange() {
  const sel = document.getElementById('recClass');
  const target = document.getElementById('recStudent');
  if (!sel || !target) return;
  const classId = sel.value;
  const list = cache.students.filter(s => s.classId === classId);
  target.innerHTML = list.length===0 ? '<option value="">لا يوجد طلاب في هذا الفصل</option>' : list.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');
}
async function submitTeacherRecord() {
  const studentId = document.getElementById('recStudent').value;
  const typeId = document.getElementById('recType').value;
  const note = document.getElementById('recNote').value.trim();
  if (!studentId) return showToast('اختر الطالب', true);
  if (!typeId) return showToast('اختر النوع', true);
  try {
    if (recordKind === 'violation') {
      const result = await api.post('/api/violations', { studentId, typeId, note });
      const fileInput = document.getElementById('recAttachment');
      if (fileInput && fileInput.files[0]) {
        const fd = new FormData(); fd.append('file', fileInput.files[0]);
        await api.upload('/api/violations/' + result.violation.id + '/attachment', fd);
      }
      const vt = cache.violationTypes.find(v => v.id === typeId);
      const n = result.occurrence;
      const actionText = vt ? (vt.actions[Math.min(n,3)] || 'لم يُحدَّد إجراء') : '';
      await refresh();
      showToast(`تم التسجيل — المرة رقم ${n}. الإجراء: ${actionText}${n>=3?' — ظهر تقرير للمسؤول':''}`);
    } else {
      await api.post('/api/merits', { studentId, meritTypeId: typeId, note });
      await refresh();
      showToast('تم تسجيل السلوك الإيجابي');
    }
  } catch (e) { showToast(e.message, true); }
}

/* ---------------- TEACHER: my log ---------------- */
function tabMyLog() {
  const mine = combinedRecords().sort((a,b) => b.date.localeCompare(a.date));
  return `
  <h1 class="page-title">سجلّي</h1>
  <p class="page-desc">كل ما سجّلته من مخالفات وملاحظات إيجابية.</p>
  <div class="card">
    ${mine.length===0?'<div class="empty">لم تسجّل أي شيء بعد</div>':`
    <table><thead><tr><th>النوع</th><th>الطالب</th><th>الفصل</th><th>التصنيف</th><th>المرة</th><th>التاريخ</th><th>ملاحظة</th></tr></thead><tbody>
      ${mine.map(r => {
        const s = cache.students.find(x=>x.id===r.studentId);
        const n = r.kind==='violation' ? occurrenceCount(r.studentId, r.typeId, r.date) : null;
        const catName = r.kind==='violation' ? typeName(r.typeId) : meritTypeName(r.typeId);
        return `<tr><td><span class="kind-tag ${r.kind}">${r.kind==='violation'?'مخالفة':'إيجابي'}</span></td><td>${esc(studentName(r.studentId))}</td><td>${s && s.classId?esc(className(s.classId)):'—'}</td><td>${esc(catName)}</td><td>${n!==null?`<span class="badge ${flagClass(n)}">${n}</span>`:'—'}</td><td>${fmtDate(r.date)}</td><td class="muted">${esc(r.note||'—')}</td></tr>`;
      }).join('')}
    </tbody></table>`}
  </div>`;
}

init();
