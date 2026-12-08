'use strict';
/* =====================================================================
   HỆ THỐNG QUẢN LÝ KẾT QUẢ HỌC TẬP – THPT HÀN THUYÊN
   Dữ liệu tạm lưu trong localStorage (bản giao diện); CSDL thật xem database.sql
   ===================================================================== */
const KEY = 'hanthuyen_qlkq_v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowStr = () => new Date().toLocaleString('vi-VN');
const todayISO = () => new Date().toISOString().slice(0, 10);
const fmtDate = d => d ? d.split('-').reverse().join('/') : '';
const pad = n => String(n).padStart(2, '0');
const round1 = x => Math.round(x * 10) / 10;
const isNum = v => v !== null && v !== undefined && v !== '' && !isNaN(v);
const clone = o => JSON.parse(JSON.stringify(o));
const GRADE_LETTER = { 10: 'C', 11: 'B', 12: 'A' };
const ROLE_NAME = { hs: 'Học sinh', gv: 'Giáo viên', bgh: 'Ban giám hiệu', admin: 'Quản trị viên', ph: 'Phụ huynh' };
const STATUS_NAME = { draft: 'Nháp', pending: 'Đã gửi', approved: 'Đã duyệt', rejected: 'Từ chối' };
const MAX_SI_SO = 45; // Sĩ số tối đa mỗi lớp (RB9)

let DB, S = null;
const state = { page: 'home', hk: 1, asg: '', cls: '', view: 'hk' };

/* ----------------------------- DỮ LIỆU MẪU ----------------------------- */
function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

function seedDB() {
  const r = rng(20261015);
  const pick = a => a[Math.floor(r() * a.length)];
  const subjects = [
    ['toan', 'Toán'], ['van', 'Ngữ văn'], ['anh', 'Tiếng Anh'], ['ly', 'Vật lí'], ['hoa', 'Hóa học'],
    ['sinh', 'Sinh học'], ['su', 'Lịch sử'], ['dia', 'Địa lí'], ['gdcd', 'GDCD'], ['tin', 'Tin học']
  ].map(([id, name]) => ({ id, name, heSoMon: 1, soTiet: 2 }));
  const teachers = [
    { id: 'gv01', name: 'Nguyễn Thị Hoa' },
    { id: 'gv02', name: 'Trần Văn Nam' },
    { id: 'gv03', name: 'Lê Minh Tuấn' },
    { id: 'gv04', name: 'Phạm Thu Hà' },
    { id: 'gv05', name: 'Hoàng Quốc Bảo' },
    { id: 'gv06', name: 'Vũ Ngọc Lan' },
    { id: 'gv07', name: 'Đặng Hải Long' }
  ];
  const classes = [
    { id: '10-1', grade: 10, num: 1, gvcn: 'gv01' }, { id: '10-2', grade: 10, num: 2, gvcn: 'gv02' },
    { id: '11-1', grade: 11, num: 1, gvcn: 'gv03' }, { id: '12-1', grade: 12, num: 1, gvcn: 'gv04' }
  ];
  const tmap = { toan: 'gv01', van: 'gv02', anh: 'gv03', ly: 'gv04', hoa: 'gv05', sinh: 'gv05', su: 'gv06', dia: 'gv06', gdcd: 'gv06', tin: 'gv07' };
  const assign = [];
  classes.forEach(c => subjects.forEach(s => [1, 2].forEach(hk => assign.push({ classId: c.id, sub: s.id, hk, teacher: (s.id === 'toan' && c.id === '12-1') ? 'gv07' : tmap[s.id] }))));

  const ho = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi'];
  const dem = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Anh', 'Quốc', 'Thu', 'Hải'];
  const ten = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Hiếu', 'Khánh', 'Lan', 'Linh', 'Nam', 'Phúc', 'Quân', 'Trang', 'Vy', 'Yến'];
  const students = [], users = [
    { username: 'admin', password: 'admin123', role: 'admin', name: 'Quản trị hệ thống', ref: 'admin', locked: false },
    { username: 'bgh', password: 'bgh123', role: 'bgh', name: 'Thầy Hiệu trưởng', ref: 'bgh', locked: false }
  ];
  teachers.forEach(t => users.push({ username: t.id, password: '123', role: 'gv', name: t.name, ref: t.id, locked: false }));
  classes.forEach(c => {
    for (let i = 1; i <= 10; i++) {
      const id = GRADE_LETTER[c.grade] + c.num + pad(i);
      const st = {
        id, stt: i, classId: c.id, gender: r() > .5 ? 'Nam' : 'Nữ',
        name: pick(ho) + ' ' + pick(dem) + ' ' + pick(ten),
        dob: `${2026 - 15 - (c.grade - 10)}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`,
        ability: 5 + r() * 4
      };
      students.push(st);
      users.push({ username: id, password: '123', role: 'hs', name: st.name, ref: id, locked: false });
    }
  });
  // Mỗi học sinh có một tài khoản phụ huynh liên kết (RB10)
  const parents = [], links = [];
  students.forEach(st => {
    const pname = 'Phụ huynh ' + st.name, pid = 'PH' + st.id;
    parents.push({ id: pid, name: pname });
    users.push({ username: pid, password: '123', role: 'ph', name: pname, ref: pid, locked: false });
    links.push({ sid: st.id, pid });
  });
  const clamp = v => Math.max(0, Math.min(10, round1(v)));
  const scores = {};
  students.forEach(st => subjects.forEach(sb => {
    const g = () => clamp(st.ability + (r() - .5) * 3);
    const d = { tx: [g(), g(), g()], gk: g(), ck: g() };
    const pendingCase = (st.classId === '10-2' && sb.id === 'van') || (st.classId === '12-1' && sb.id === 'hoa');
    scores[`${st.id}|${sb.id}|1`] = pendingCase ? { draft: d, pub: null, status: 'pending', reason: '' } : { draft: d, pub: clone(d), status: 'approved', reason: '' };
  }));
  return {
    settings: {
      year: '2026 - 2027',
      hk: {
        1: { start: '2026-09-05', end: '2026-12-25' },
        2: { start: '2027-01-05', end: '2027-05-25' }
      },
      rules: { txCols: 3, wTx: 1, wGk: 2, wCk: 3, gioi: 8, kha: 6.5, tb: 5, yeu: 3.5, wHk1: 1, wHk2: 2 }
    },
    subjects, teachers, classes, assign, students, users, parents, links, scores, logs: []
  };
}

function loadDB() {
  try { DB = JSON.parse(localStorage.getItem(KEY)); } catch (e) { DB = null; }
  // Dữ liệu cũ thiếu cấu trúc mới (phụ huynh, liên kết, phân công theo học kỳ) thì tạo lại dữ liệu mẫu
  if (!DB || !DB.settings || !DB.parents || !DB.links || DB.assign.some(a => !a.hk) || DB.absences || DB.conduct || (DB.settings.hk[1] || {}).locked !== undefined) { DB = seedDB(); saveDB(); }
}
function saveDB() { localStorage.setItem(KEY, JSON.stringify(DB)); }

/* ----------------------------- TRUY VẤN ----------------------------- */
const subj = id => DB.subjects.find(x => x.id === id);
const cls = id => DB.classes.find(x => x.id === id);
const stu = id => DB.students.find(x => x.id === id);
const tea = id => DB.teachers.find(x => x.id === id);
const studentsOf = cid => DB.students.filter(s => s.classId === cid).sort((a, b) => a.stt - b.stt);
const rec = (sid, sub, hk) => DB.scores[`${sid}|${sub}|${hk}`];
const rules = () => DB.settings.rules;
const hkSet = hk => DB.settings.hk[hk];
const isGvcn = () => DB.classes.some(c => c.gvcn === S.ref);
const teacherName = id => (tea(id) || {}).name || '—';
const hsOf = id => (subj(id) && subj(id).heSoMon) || 1;                 // hệ số môn (MonHoc.heSoMon)
const parentsOf = sid => DB.links.filter(l => l.sid === sid).map(l => DB.parents.find(p => p.id === l.pid)).filter(Boolean);
const childrenOf = pid => DB.links.filter(l => l.pid === pid).map(l => stu(l.sid)).filter(Boolean);
const assignsFor = (teacherId, hk) => DB.assign.filter(a => a.teacher === teacherId && a.hk === hk);
const teacherOf = (cid, sub, hk) => { const a = DB.assign.find(x => x.classId === cid && x.sub === sub && x.hk === hk); return a ? a.teacher : ''; };
const hasScores = sid => Object.keys(DB.scores).some(k => k.startsWith(sid + '|'));
const gradedGroup = (cid, sub, hk) => studentsOf(cid).some(s => !!rec(s.id, sub, hk));
const pubOf = r => (r && r.status === 'approved') ? r.pub : null;      // chỉ điểm đã được BGH duyệt (RB11)
const activeOf = cid => studentsOf(cid).filter(s => s.trangThai !== 'Nghỉ học');   // sĩ số = học sinh đang học (RB9)
// Mọi bảng điểm của lớp trong học kỳ đã được duyệt (RB11)
const classHkApproved = (cid, hk) => DB.assign.filter(a => a.classId === cid && a.hk === hk)
  .every(a => activeOf(cid).every(s => { const r = rec(s.id, a.sub, hk); return !!r && r.status === 'approved'; }));

/* ----------------------------- TÍNH ĐIỂM ----------------------------- */
function calcAvg(d) {
  if (!d || !isNum(d.gk) || !isNum(d.ck)) return null;
  const R = rules(), tx = (d.tx || []).slice(0, R.txCols).filter(isNum).map(Number);
  if (tx.length < R.txCols) return null;
  const sum = tx.reduce((a, b) => a + b, 0) * R.wTx + d.gk * R.wGk + d.ck * R.wCk;
  return round1(sum / (tx.length * R.wTx + R.wGk + R.wCk));
}
function xepLoai(avg) {
  if (avg === null || avg === undefined) return '—';
  const R = rules();
  return avg >= R.gioi ? 'Giỏi' : avg >= R.kha ? 'Khá' : avg >= R.tb ? 'Trung bình' : avg >= R.yeu ? 'Yếu' : 'Kém';
}
const badge = t => {
  const m = { 'Giỏi': 'gioi', 'Khá': 'kha', 'Trung bình': 'tb', 'Yếu': 'yeu', 'Kém': 'kem', 'Tốt': 'tot' };
  return t && t !== '—' ? `<span class="badge b-${m[t] || 'tb'}">${esc(t)}</span>` : '—';
};
const sBadge = s => `<span class="badge b-${s}">${STATUS_NAME[s] || s}</span>`;
const fmt = v => isNum(v) ? Number(v).toFixed(1).replace(/\.0$/, '') : '—';

function hkResult(sid, hk, pub = true, subs = null) {
  const list = subs || DB.subjects.map(s => s.id);
  const rows = list.map(id => {
    const r = rec(sid, id, hk);
    const d = r ? (pub ? pubOf(r) : r.draft) : null;
    return { sub: id, d, avg: calcAvg(d), status: r && r.status };
  });
  const av = rows.map(x => x.avg);
  let complete = av.length > 0 && av.every(v => v !== null);
  if (pub && complete && stu(sid)) complete = classHkApproved(stu(sid).classId, hk);
  // ĐTB học kỳ = bình quân gia quyền theo hệ số môn; chỉ tính khi mọi môn đã được duyệt (RB11)
  const wsum = rows.reduce((a, x) => a + hsOf(x.sub), 0);
  const avg = complete ? round1(rows.reduce((a, x) => a + x.avg * hsOf(x.sub), 0) / wsum) : null;
  return { rows, avg, hl: xepLoai(avg), complete };
}
function summaryOf(sid, hk) {
  if (hk !== 3) return hkResult(sid, hk);
  const rows = yearRows(sid), full = rows.every(r => r.cn !== null), wsum = rows.reduce((a, r) => a + hsOf(r.sub), 0);
  const avg = full ? round1(rows.reduce((a, r) => a + r.cn * hsOf(r.sub), 0) / wsum) : null;
  return { avg, hl: xepLoai(avg), complete: full };
}
function yearRows(sid) {
  const R = rules();
  return DB.subjects.map(s => {
    const a = calcAvg(pubOf(rec(sid, s.id, 1))), b = calcAvg(pubOf(rec(sid, s.id, 2)));
    const cn = (a !== null && b !== null) ? round1((a * R.wHk1 + b * R.wHk2) / (R.wHk1 + R.wHk2)) : null;
    return { sub: s.id, a, b, cn };
  });
}

/* ----------------------------- TIỆN ÍCH UI ----------------------------- */
function toast(msg, type = 'ok') {
  const t = document.createElement('div'); t.className = 'toast ' + type; t.textContent = msg;
  $('#toastRoot').appendChild(t); setTimeout(() => t.remove(), 3800);
}
function modal(title, body, okText = 'Lưu', onOk = null, okClass = 'btn-success') {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="overlay"><div class="modal"><div class="modal-h">${title}</div><div class="modal-b">${body}</div>
    <div class="modal-f"><button class="btn btn-gray" id="mdCancel">Đóng</button>${onOk ? `<button class="btn ${okClass}" id="mdOk">${okText}</button>` : ''}</div></div></div>`;
  $('#mdCancel').onclick = closeModal;
  if (onOk) $('#mdOk').onclick = () => { if (onOk() !== false) closeModal(); };
}
const closeModal = () => { $('#modalRoot').innerHTML = ''; };
const val = id => ($('#' + id) || {}).value;
const opts = (arr, sel) => arr.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const hkSelect = (withYear = false) => `<select onchange="A.setHk(this.value)">${opts([[1, 'Học kỳ 1'], [2, 'Học kỳ 2']].concat(withYear ? [[3, 'Cả năm']] : []), state.hk)}</select>`;
function addLog(o) { DB.logs.unshift({ time: nowStr(), ...o }); } // Nhật ký được giữ đầy đủ, không xóa bớt (RB8)
const content = html => { $('#content').innerHTML = html; };
const title = (icon, t) => `<div class="page-title">${icon} ${t}</div>`;

/* ----------------------------- ĐĂNG NHẬP ----------------------------- */
const MENU = {
  hs: [['home', '🏠', 'Trang chủ'], ['kqht', '📊', 'Kết quả học tập'], ['info', '👤', 'Thông tin cá nhân']],
  gv: [['home', '🏠', 'Trang chủ'], ['nhapdiem', '✏️', 'Nhập điểm'], ['bangdiem', '📋', 'Bảng điểm & tra cứu'], ['chunhiem', '👨‍🏫', 'Lớp chủ nhiệm'], ['lichsu', '🕘', 'Lịch sử sửa điểm']],
  bgh: [['home', '🏠', 'Trang chủ'], ['duyet', '✅', 'Duyệt điểm'], ['lichsu', '🕘', 'Lịch sử sửa điểm']],
  ph: [['home', '🏠', 'Trang chủ'], ['kqht', '📊', 'Kết quả học tập']],
  admin: [['home', '🏠', 'Trang chủ'], ['taikhoan', '🔑', 'Tài khoản & phân quyền'], ['hocsinh', '🧑‍🎓', 'Học sinh'], ['lop', '🏫', 'Lớp học'], ['mon', '📚', 'Môn học'], ['phancong', '🗂️', 'Phân công giảng dạy'], ['kyhoc', '🗓️', 'Năm học & học kỳ'], ['lichsu', '🕘', 'Nhật ký hệ thống']]
};

const A = {};
A.login = e => {
  e.preventDefault();
  const u = val('lgUser').trim().toLowerCase(), p = val('lgPass');
  const acc = DB.users.find(x => x.username.toLowerCase() === u);
  if (!acc || acc.password !== p) return toast('Thông tin đăng nhập không đúng', 'err');
  if (acc.locked) return toast('Tài khoản đã bị khóa', 'err');
  S = acc; sessionStorage.setItem('ht_user', acc.username);
  state.page = 'home'; state.hk = 1; enterApp();
};
A.logout = () => { S = null; sessionStorage.removeItem('ht_user'); $('#appView').hidden = true; $('#loginView').hidden = false; $('#lgPass').value = ''; document.body.classList.remove('nav-open'); };
A.setHk = v => { state.hk = +v; go(state.page); };
A.go = p => go(p);

function enterApp() {
  $('#loginView').hidden = true; $('#appView').hidden = false;
  $('#userName').textContent = S.name; $('#userRole').textContent = ROLE_NAME[S.role];
  $('#userAvatar').textContent = S.name.trim().split(' ').pop()[0].toUpperCase();
  $('#yearChip').textContent = 'Năm học ' + DB.settings.year;
  const menu = MENU[S.role].filter(m => m[0] !== 'chunhiem' || isGvcn());
  $('#nav').innerHTML = menu.map(([id, ic, t]) => `<button data-p="${id}" onclick="go('${id}')"><span>${ic}</span>${t}</button>`).join('');
  go(state.page);
}
function go(page) {
  if (S.locked) { toast('Tài khoản đã bị khóa', 'err'); return A.logout(); }
  const menu = MENU[S.role].map(m => m[0]);
  if (!menu.includes(page)) page = 'home';
  if (state.hk === 3 && !['kqht', 'chunhiem'].includes(page)) state.hk = 1;
  state.page = page; document.body.classList.remove('nav-open');
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.p === page));
  const fn = PAGES[S.role][page]; fn();
  window.scrollTo(0, 0);
}
window.go = go; window.A = A;

/* ----------------------------- BẢNG ĐIỂM DÙNG CHUNG ----------------------------- */
function resultHTML(sid, hk, o = {}) {
  const R = rules(), res = hkResult(sid, hk, o.pub !== false, o.subs);
  const head = `<tr><th class="left">Môn học</th>${Array.from({ length: R.txCols }, (_, i) => `<th>TX${i + 1}</th>`).join('')}<th>Giữa kỳ</th><th>Cuối kỳ</th><th>ĐTB môn</th><th>Học lực môn</th></tr>`;
  const body = res.rows.map(x => {
    const d = x.d || {};
    return `<tr><td class="left"><b>${esc(subj(x.sub).name)}</b></td>${Array.from({ length: R.txCols }, (_, i) => `<td>${fmt((d.tx || [])[i])}</td>`).join('')}<td>${fmt(d.gk)}</td><td>${fmt(d.ck)}</td><td><b>${fmt(x.avg)}</b></td><td>${badge(xepLoai(x.avg))}</td></tr>`;
  }).join('');
  let foot = '';
  if (!o.subs) {
    foot = `<tfoot><tr><td class="left" colspan="${R.txCols + 3}">Điểm trung bình các môn</td><td colspan="2">${fmt(res.avg)}</td></tr>
      <tr><td class="left" colspan="${R.txCols + 3}">Học lực</td><td colspan="2">${badge(res.hl)}</td></tr></tfoot>`;
  }
  return `<div class="table-wrap"><table><thead>${head}</thead><tbody>${body}</tbody>${foot}</table></div>`;
}
function yearHTML(sid) {
  const rows = yearRows(sid);
  const full = rows.every(r => r.cn !== null), wsum = rows.reduce((a, r) => a + hsOf(r.sub), 0);
  const avg = full ? round1(rows.reduce((a, r) => a + r.cn * hsOf(r.sub), 0) / wsum) : null;
  return `<div class="table-wrap"><table><thead><tr><th class="left">Môn học</th><th>ĐTB HK1</th><th>ĐTB HK2</th><th>Cả năm</th><th>Xếp loại</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td class="left"><b>${esc(subj(r.sub).name)}</b></td><td>${fmt(r.a)}</td><td>${fmt(r.b)}</td><td><b>${fmt(r.cn)}</b></td><td>${badge(xepLoai(r.cn))}</td></tr>`).join('')}
    </tbody><tfoot><tr><td class="left">Trung bình cả năm</td><td colspan="2"></td><td>${fmt(avg)}</td><td>${badge(xepLoai(avg))}</td></tr></tfoot></table></div>`;
}

/* ============================== TRANG HỌC SINH ============================== */
const PAGES = { hs: {}, gv: {}, bgh: {}, admin: {}, ph: {} };

PAGES.hs.home = () => {
  const s = stu(S.ref), c = cls(s.classId), res = hkResult(s.id, 1);
  content(`${title('🏠', 'Trang chủ học sinh')}
  <div class="card"><h3>👤 Thông tin học sinh</h3><div class="info-grid">
    <div><small>Họ và tên</small><b>${esc(s.name)}</b></div><div><small>Mã học sinh</small><b>${s.id}</b></div>
    <div><small>Lớp</small><b>${c.id}</b></div><div><small>Ngày sinh</small><b>${fmtDate(s.dob)}</b></div>
    <div><small>Giới tính</small><b>${s.gender}</b></div><div><small>Giáo viên chủ nhiệm</small><b>${esc(teacherName(c.gvcn))}</b></div>
    <div><small>Năm học</small><b>${DB.settings.year}</b></div></div></div>
  <div class="grid-cards">
    <div class="stat s-blue">ĐTB HK1<b>${fmt(res.avg)}</b></div>
    <div class="stat s-green">Học lực HK1<b style="font-size:24px">${res.hl}</b></div>
    
    <div class="stat s-purple">Số môn học<b>${DB.subjects.length}</b></div></div>
  <div class="card"><h3>⚡ Truy cập nhanh</h3><div class="shortcuts">
    <button class="btn btn-primary" onclick="go('kqht')"><span>📊</span>Kết quả học tập</button>
    <button class="btn btn-purple" onclick="go('info')"><span>👤</span>Thông tin cá nhân</button></div></div>
  <div class="card"><h3>📚 Môn học</h3><div class="subject-grid">
    ${DB.subjects.map(sb => { const a = DB.assign.find(x => x.classId === c.id && x.sub === sb.id && x.hk === 1); return `<div class="subject-chip"><b>${esc(sb.name)}</b><small>GV: ${esc(a ? teacherName(a.teacher) : '—')}</small></div>`; }).join('')}
  </div></div>`);
};
function studentResultHTML(s) {
  const hk = state.hk;
  if (hk === 3) return yearHTML(s.id);
  const res = hkResult(s.id, hk);
  if (!res.rows.some(x => x.status === 'approved')) return '<div class="notice warn">Chưa có kết quả được duyệt cho học kỳ này.</div>';
  const partial = res.complete ? '' : '<div class="notice warn">Kết quả tổng hợp chưa đầy đủ: một số môn chưa được Ban giám hiệu duyệt. Chỉ hiển thị các môn đã duyệt.</div>';
  return partial + resultHTML(s.id, hk);
}
PAGES.hs.kqht = () => {
  const s = stu(S.ref);
  content(`${title('📊', 'Kết quả học tập – ' + esc(s.name) + ' (' + s.classId + ')')}
  <div class="notice">ℹ️ Chỉ hiển thị điểm đã được Ban giám hiệu <b>duyệt và chốt</b>.</div>
  <div class="card"><div class="toolbar">${hkSelect(true)}<span class="grow"></span></div>
  ${studentResultHTML(s)}</div>`);
};

/* ============================== TRANG PHỤ HUYNH ============================== */
PAGES.ph.home = () => {
  const kids = childrenOf(S.ref);
  content(`${title('🏠', 'Trang chủ phụ huynh')}
  <div class="card"><h3>👪 Thông tin con em</h3><div class="table-wrap"><table><thead><tr><th>Mã HS</th><th class="left">Họ và tên</th><th>Lớp</th><th>ĐTB HK1</th><th>Học lực HK1</th></tr></thead><tbody>
  ${kids.map(s => { const r = hkResult(s.id, 1); return `<tr><td><b>${s.id}</b></td><td class="left">${esc(s.name)}</td><td>${s.classId}</td><td><b>${fmt(r.avg)}</b></td><td>${badge(r.hl)}</td></tr>`; }).join('') || '<tr><td colspan="5">Tài khoản chưa được liên kết với học sinh nào</td></tr>'}
  </tbody></table></div></div>
  <div class="card"><h3>⚡ Truy cập nhanh</h3><div class="shortcuts"><button class="btn btn-primary" onclick="go('kqht')"><span>📊</span>Kết quả học tập</button></div></div>`);
};
PAGES.ph.kqht = () => {
  const kids = childrenOf(S.ref);
  if (!kids.length) return content(title('📊', 'Kết quả học tập') + '<div class="notice warn">Tài khoản chưa được liên kết với học sinh nào.</div>');
  if (!kids.some(k => k.id === state.child)) state.child = kids[0].id;
  const s = stu(state.child);
  content(`${title('📊', 'Kết quả học tập của con – ' + esc(s.name) + ' (' + s.classId + ')')}
  <div class="notice">ℹ️ Chỉ hiển thị điểm đã được Ban giám hiệu <b>duyệt và chốt</b>. Phụ huynh chỉ xem được kết quả của con.</div>
  <div class="card"><div class="toolbar"><select onchange="state.child=this.value;go('kqht')">${opts(kids.map(k => [k.id, k.name + ' (' + k.id + ')']), s.id)}</select>${hkSelect(true)}<span class="grow"></span></div>
  ${studentResultHTML(s)}</div>`);
};

PAGES.hs.info = () => {
  const s = stu(S.ref), c = cls(s.classId);
  content(`${title('👤', 'Thông tin cá nhân')}<div class="card"><div class="info-grid">
  <div><small>Họ và tên</small><b>${esc(s.name)}</b></div><div><small>Mã học sinh (tên đăng nhập)</small><b>${s.id}</b></div>
  <div><small>Lớp</small><b>${c.id} (Khối ${c.grade})</b></div><div><small>Số thứ tự</small><b>${s.stt}</b></div>
  <div><small>Ngày sinh</small><b>${fmtDate(s.dob)}</b></div><div><small>Giới tính</small><b>${s.gender}</b></div>
  <div><small>GVCN</small><b>${esc(teacherName(c.gvcn))}</b></div></div>
  <p><small>Học sinh chỉ được xem thông tin của mình, không được chỉnh sửa điểm.</small></p></div>`);
};

/* ============================== TRANG GIÁO VIÊN ============================== */
const myAssign = () => assignsFor(S.ref, state.hk);
const pendingCount = () => Object.values(DB.scores).filter(x => x.status === 'pending').length;

PAGES.gv.home = () => {
  const as = myAssign(), mine = Object.entries(DB.scores).filter(([k]) => { const [sid, sb, hk] = k.split('|'); return +hk === state.hk && as.some(a => a.classId === (stu(sid) || {}).classId && a.sub === sb); });
  const cnt = s => mine.filter(([, v]) => v.status === s).length;
  content(`${title('🏠', 'Xin chào, ' + esc(S.name))}
  <div class="grid-cards"><div class="stat s-blue">Lớp–môn được phân công<b>${as.length}</b></div>
  <div class="stat s-orange">Chờ duyệt<b>${cnt('pending')}</b></div><div class="stat s-green">Đã duyệt<b>${cnt('approved')}</b></div>
  <div class="stat s-red">Bị từ chối<b>${cnt('rejected')}</b></div></div>
  <div class="card"><h3>📚 Phân công giảng dạy của bạn</h3><div class="table-wrap"><table><thead><tr><th>Lớp</th><th>Môn</th><th>Sĩ số</th><th>Thao tác</th></tr></thead><tbody>
  ${as.map(a => `<tr><td>${a.classId}</td><td>${esc(subj(a.sub).name)}</td><td>${studentsOf(a.classId).length}</td><td><button class="btn btn-sm btn-success" onclick="state.asg='${a.classId}|${a.sub}';go('nhapdiem')">✏️ Nhập điểm</button></td></tr>`).join('') || '<tr><td colspan="4">Chưa được phân công</td></tr>'}
  </tbody></table></div>${isGvcn() ? `<p>👨‍🏫 Bạn là GVCN lớp <b>${DB.classes.filter(c => c.gvcn === S.ref).map(c => c.id).join(', ')}</b>. <a href="#" onclick="go('chunhiem');return false">Xem thống kê lớp</a></p>` : ''}</div>`);
};
window.state = state;

PAGES.gv.nhapdiem = () => {
  const as = myAssign();
  if (!as.length) return content(title('✏️', 'Nhập điểm') + '<div class="notice warn">Bạn chưa được phân công giảng dạy.</div>');
  if (!as.some(a => `${a.classId}|${a.sub}` === state.asg)) state.asg = `${as[0].classId}|${as[0].sub}`;
  const R = rules();
  content(`${title('✏️', 'Nhập điểm')}
  <div class="card"><div class="toolbar">
    <select onchange="state.asg=this.value;go('nhapdiem')">${opts(as.map(a => [`${a.classId}|${a.sub}`, `Lớp ${a.classId} – ${subj(a.sub).name}`]), state.asg)}</select>${hkSelect()}
    <span class="grow"></span>
    <button class="btn btn-warn" onclick="A.saveScores(false)">💾 Lưu điểm</button>
    <button class="btn btn-success" onclick="A.saveScores(true)">📨 Chốt & gửi BGH duyệt</button></div>
  <div class="notice">Thang điểm 0–10 · ${R.txCols} cột thường xuyên (hệ số ${R.wTx}) · Giữa kỳ (hệ số ${R.wGk}) · Cuối kỳ (hệ số ${R.wCk}). Điểm chỉ hiển thị cho học sinh sau khi BGH duyệt.</div>
  <div class="table-wrap"><table><thead><tr><th>STT</th><th>Mã HS</th><th class="left">Họ và tên</th>${Array.from({ length: R.txCols }, (_, i) => `<th>TX${i + 1}</th>`).join('')}<th>GK</th><th>CK</th><th>ĐTB</th><th>Trạng thái</th></tr></thead><tbody id="scBody">${scoreRows()}</tbody></table></div></div>`);
};
function scoreRows() {
  const [cid, sb] = state.asg.split('|'), hk = state.hk, R = rules();
  const inp = (sid, k, v) => `<td><input class="sc" type="number" min="0" max="10" step="0.1" data-sid="${sid}" data-k="${k}" value="${isNum(v) ? v : ''}" ${(rec(sid, sb, hk) || {}).status === 'pending' || (stu(sid) || {}).trangThai === 'Nghỉ học' ? 'disabled' : ''} oninput="A.live('${sid}')"></td>`;
  return studentsOf(cid).map(s => {
    const r = rec(s.id, sb, hk), d = r ? r.draft : {}, st = r ? r.status : 'draft';
    return `<tr><td>${s.stt}</td><td>${s.id}</td><td class="left">${esc(s.name)}</td>
      ${Array.from({ length: R.txCols }, (_, i) => inp(s.id, 'tx' + i, (d.tx || [])[i])).join('')}${inp(s.id, 'gk', d.gk)}${inp(s.id, 'ck', d.ck)}
      <td><b id="avg_${s.id}">${fmt(calcAvg(d))}</b></td><td title="${esc(st === 'rejected' ? (r.rejectReason || '') : (r && r.reason) || '')}">${r ? sBadge(st) : '<span class="badge b-draft">Chưa nhập</span>'}</td></tr>`;
  }).join('');
}
const readRow = sid => {
  const R = rules(), get = k => { const e = document.querySelector(`input[data-sid="${sid}"][data-k="${k}"]`); return e ? e.value.trim() : ''; };
  return { tx: Array.from({ length: R.txCols }, (_, i) => get('tx' + i)), gk: get('gk'), ck: get('ck') };
};
const normRow = d => ({ tx: d.tx.map(v => v === '' ? null : Number(v)), gk: d.gk === '' ? null : Number(d.gk), ck: d.ck === '' ? null : Number(d.ck) });
const brief = d => d ? `TX:${(d.tx || []).map(fmt).join(',')} | GK:${fmt(d.gk)} | CK:${fmt(d.ck)}` : '(trống)';
A.live = sid => { const d = normRow(readRow(sid)); const el = $('#avg_' + sid); if (el) el.textContent = fmt(calcAvg(d)); };

A.saveScores = submit => {
  const [cid, sb] = state.asg.split('|'), hk = state.hk, R = rules();
  if (teacherOf(cid, sb, hk) !== S.ref) return toast('Bạn không được phân công môn này cho lớp này trong học kỳ đã chọn', 'err');
  if (studentsOf(cid).some(s => (rec(s.id, sb, hk) || {}).status === 'pending')) return toast('Bảng điểm đang ở trạng thái Đã gửi, chờ Ban giám hiệu duyệt – không thể sửa', 'err');
  const list = activeOf(cid), errs = [], rows = {};
  document.querySelectorAll('input.sc').forEach(i => i.classList.remove('bad'));
  list.forEach(s => {
    const raw = readRow(s.id); rows[s.id] = normRow(raw);
    const all = [...raw.tx.map((v, i) => ['tx' + i, v]), ['gk', raw.gk], ['ck', raw.ck]];
    all.forEach(([k, v]) => {
      const bad = v !== '' && (isNaN(v) || Number(v) < 0 || Number(v) > 10);
      const miss = submit && v === '';
      if (bad || miss) { errs.push(`${s.name}: ${bad ? 'điểm ' + v + ' không hợp lệ (0–10)' : 'chưa nhập đầy đủ điểm'}`); const e = document.querySelector(`input[data-sid="${s.id}"][data-k="${k}"]`); if (e) e.classList.add('bad'); }
    });
  });
  if (errs.length) return toast(`Lỗi: ${errs[0]}${errs.length > 1 ? ` (và ${errs.length - 1} lỗi khác)` : ''}`, 'err');
  const changed = list.filter(s => { const r = rec(s.id, sb, hk); return JSON.stringify(rows[s.id]) !== JSON.stringify(r ? r.draft : { tx: Array(R.txCols).fill(null), gk: null, ck: null }); });
  const needReason = changed.some(s => { const r = rec(s.id, sb, hk); return r && r.status === 'approved'; });
  const apply = reason => {
    list.forEach(s => {
      const key = `${s.id}|${sb}|${hk}`, r = DB.scores[key], nd = rows[s.id];
      if (changed.includes(s)) {
        addLog({ by: S.ref, byName: S.name, sid: s.id, sname: s.name, cid, sub: sb, hk, old: brief(r && r.draft), neu: brief(nd), reason: reason || '' });
        if (!r) DB.scores[key] = { draft: nd, pub: null, status: 'draft', reason: reason || '' };
        else {
          r.draft = nd; if (reason) r.reason = reason;
          // Sửa điểm đã duyệt: lưu và chuyển sang Đã gửi để BGH duyệt lại (use case Cập nhật điểm, bước 6)
          if (r.status === 'approved') { r.status = 'pending'; r.sentAt = todayISO(); }
          else if (r.status === 'rejected') r.status = 'draft';
        }
      }
      if (submit) { const x = DB.scores[key]; if (x && (x.status === 'draft' || x.status === 'rejected')) { x.status = 'pending'; x.sentAt = todayISO(); x.rejectReason = ''; } }
    });
    saveDB(); toast(submit ? 'Đã chốt điểm và gửi Ban giám hiệu duyệt 📨' : 'Đã lưu điểm ✔'); go('nhapdiem');
  };
  if (needReason) modal('📝 Lý do giải trình chỉnh sửa điểm', `<div class="notice warn">Bạn đang chỉnh sửa điểm đã duyệt. Vui lòng nêu lý do để Ban giám hiệu xem xét.</div><textarea id="rsn" rows="4" style="width:100%" placeholder="Ví dụ: Nhập nhầm điểm kiểm tra giữa kỳ của học sinh..."></textarea>`, 'Xác nhận', () => {
    const t = val('rsn').trim(); if (t.length < 5) { toast('Vui lòng nhập lý do (tối thiểu 5 ký tự)', 'err'); return false; } apply(t);
  }, 'btn-warn');
  else apply('');
};

/* ---- Bảng điểm lớp & tra cứu ---- */
PAGES.gv.bangdiem = () => {
  const ids = [...new Set([...myAssign().map(a => a.classId), ...DB.classes.filter(c => c.gvcn === S.ref).map(c => c.id)])].sort();
  if (!ids.length) return content(title('📋', 'Bảng điểm') + '<div class="notice warn">Chưa có lớp nào.</div>');
  if (!ids.includes(state.cls)) state.cls = ids[0];
  const homeroom = cls(state.cls).gvcn === S.ref;
  const subs = homeroom ? DB.subjects.map(s => s.id) : myAssign().filter(a => a.classId === state.cls).map(a => a.sub);
  const list = studentsOf(state.cls);
  content(`${title('📋', 'Bảng điểm lớp & tra cứu học sinh')}<div class="card"><div class="toolbar">
    <select onchange="state.cls=this.value;go('bangdiem')">${opts(ids.map(i => [i, 'Lớp ' + i]), state.cls)}</select>${hkSelect()}
    <input id="qs" placeholder="🔍 Tra cứu mã / tên học sinh" oninput="A.filterRows(this.value)" style="min-width:230px"><span class="grow"></span></div>
    <div class="notice">${homeroom ? 'Bạn là GVCN: xem được tất cả môn của lớp.' : 'Bạn chỉ xem được môn mình dạy.'} Dữ liệu là điểm đã được duyệt. Nhấn tên học sinh để xem chi tiết.</div>
    <div class="table-wrap"><table><thead><tr><th>STT</th><th>Mã</th><th class="left">Họ tên</th>${subs.map(s => `<th>${esc(subj(s).name)}</th>`).join('')}${homeroom ? '<th>ĐTB</th><th>Học lực</th>' : ''}</tr></thead><tbody id="clsBody">
    ${list.map(s => { const r = hkResult(s.id, state.hk, true, subs); return `<tr data-q="${esc((s.id + ' ' + s.name).toLowerCase())}"><td>${s.stt}</td><td>${s.id}</td><td class="left"><a href="#" onclick="A.viewStu('${s.id}',${homeroom});return false">${esc(s.name)}</a></td>${r.rows.map(x => `<td>${fmt(x.avg)}</td>`).join('')}${homeroom ? `<td><b>${fmt(r.avg)}</b></td><td>${badge(r.hl)}</td>` : ''}</tr>`; }).join('')}
    </tbody></table></div></div>`);
};
A.filterRows = q => { q = q.toLowerCase(); document.querySelectorAll('#clsBody tr').forEach(tr => tr.hidden = !tr.dataset.q.includes(q)); };
A.viewStu = (sid, full) => {
  const s = stu(sid), c = cls(s.classId);
  const subs = full ? null : myAssign().filter(a => a.classId === c.id).map(a => a.sub);
  modal(`📄 Kết quả học tập – ${esc(s.name)} (${s.id}) · HK${state.hk}`, state.hk === 3 ? yearHTML(sid) : resultHTML(sid, state.hk, { subs }));
};
/* ---- Lớp chủ nhiệm ---- */
PAGES.gv.chunhiem = () => {
  const mine = DB.classes.filter(c => c.gvcn === S.ref);
  if (!mine.some(c => c.id === state.cls)) state.cls = mine[0].id;
  const list = studentsOf(state.cls), hk = state.hk, incomplete = list.filter(s => !summaryOf(s.id, hk).complete).length;
  const cnt = { 'Giỏi': 0, 'Khá': 0, 'Trung bình': 0, 'Yếu': 0, 'Kém': 0, '—': 0 };
  list.forEach(s => { cnt[summaryOf(s.id, hk).hl]++; });
  const bar = (o, colors) => Object.entries(o).filter(([k]) => k !== '—').map(([k, v], i) => `<div class="bar-row"><span class="lbl">${k}</span><div class="bar"><i style="width:${list.length ? v / list.length * 100 : 0}%;background:${colors[i]}"></i></div><span class="val">${v} HS (${list.length ? Math.round(v / list.length * 100) : 0}%)</span></div>`).join('');
  content(`${title('👨‍🏫', 'Lớp chủ nhiệm ' + state.cls)}${incomplete ? `<div class="notice warn">Kết quả tổng hợp chưa đầy đủ: ${incomplete} học sinh còn môn chưa được Ban giám hiệu duyệt. Chỉ hiển thị các môn đã duyệt.</div>` : ''}<div class="card"><div class="toolbar">
    <select onchange="state.cls=this.value;go('chunhiem')">${opts(mine.map(c => [c.id, 'Lớp ' + c.id]), state.cls)}</select>${hkSelect(true)}<span class="grow"></span></div></div>
  <div class="grid-cards"><div class="stat s-blue">Sĩ số<b>${list.length}</b></div><div class="stat s-green">Giỏi<b>${cnt['Giỏi']}</b></div><div class="stat s-teal">Khá<b>${cnt['Khá']}</b></div>
   <div class="stat s-orange">Trung bình<b>${cnt['Trung bình']}</b></div><div class="stat s-red">Yếu/Kém<b>${cnt['Yếu'] + cnt['Kém']}</b></div><div class="stat s-purple">Chưa đủ điểm<b>${cnt['—']}</b></div></div>
  <div class="card"><h3>📊 Thống kê học lực</h3>${bar(cnt, ['#2e9e5b', '#1e88e5', '#f59e0b', '#ef6c00', '#e53935'])}</div>
  <div class="card"><h3>📋 Danh sách học sinh lớp ${state.cls}</h3><div class="table-wrap"><table><thead><tr><th>STT</th><th>Mã</th><th class="left">Họ tên</th><th>Ngày sinh</th><th>ĐTB</th><th>Học lực</th></tr></thead><tbody>
  ${list.map(s => { const r = summaryOf(s.id, hk); return `<tr><td>${s.stt}</td><td>${s.id}</td><td class="left"><a href="#" onclick="A.viewStu('${s.id}',true);return false">${esc(s.name)}</a></td><td>${fmtDate(s.dob)}</td><td><b>${fmt(r.avg)}</b></td><td>${badge(r.hl)}</td></tr>`; }).join('')}
  </tbody></table></div></div>`);
};

/* ---- Lịch sử (GV / BGH / Admin) ---- */
const logPage = () => {
  const logs = S.role === 'gv' ? DB.logs.filter(l => l.by === S.ref) : DB.logs;
  content(`${title('🕘', S.role === 'admin' ? 'Nhật ký hệ thống' : 'Lịch sử sửa điểm')}<div class="card"><div class="table-wrap"><table><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Học sinh</th><th>Môn</th><th>HK</th><th class="left">Giá trị cũ</th><th class="left">Giá trị mới</th><th class="left">Lý do / Ghi chú</th></tr></thead><tbody>
  ${logs.slice(0, 300).map(l => `<tr><td>${esc(l.time)}</td><td>${esc(l.byName || l.by)}</td><td>${esc(l.sname || '')} <small>${esc(l.sid || '')}</small></td><td>${l.sub ? esc(subj(l.sub) ? subj(l.sub).name : l.sub) : ''}</td><td>${l.hk || ''}</td><td class="left">${esc(l.old || '')}</td><td class="left">${esc(l.neu || '')}</td><td class="left">${esc(l.reason || l.note || '')}</td></tr>`).join('') || '<tr><td colspan="8">Chưa có lịch sử.</td></tr>'}
  </tbody></table></div></div>`);
};
PAGES.gv.lichsu = PAGES.bgh.lichsu = PAGES.admin.lichsu = logPage;

/* ============================== BAN GIÁM HIỆU ============================== */
function pendingGroups() {
  const g = {};
  Object.entries(DB.scores).forEach(([k, v]) => {
    if (v.status !== 'pending') return;
    const [sid, sb, hk] = k.split('|'), s = stu(sid); if (!s) return;
    const key = `${s.classId}|${sb}|${hk}`; (g[key] = g[key] || { cid: s.classId, sub: sb, hk: +hk, keys: [] }).keys.push(k);
  });
  return Object.values(g);
}
PAGES.bgh.home = () => {
  const total = DB.students.length, pg = pendingGroups();
  content(`${title('🏠', 'Tổng quan – Ban giám hiệu')}
  <div class="grid-cards"><div class="stat s-blue">Học sinh<b>${total}</b></div><div class="stat s-teal">Lớp học<b>${DB.classes.length}</b></div>
  <div class="stat s-orange">Bảng điểm chờ duyệt<b>${pg.length}</b></div><div class="stat s-purple">Giáo viên<b>${DB.teachers.length}</b></div></div>
  <div class="card"><h3>⚡ Truy cập nhanh</h3><div class="shortcuts">
  <button class="btn btn-success" onclick="go('duyet')"><span>✅</span>Duyệt điểm</button>
  <button class="btn btn-info" onclick="go('lichsu')"><span>🕘</span>Lịch sử sửa điểm</button></div></div>
`);
};
PAGES.bgh.duyet = () => {
  const pg = pendingGroups().sort((a, b) => a.cid.localeCompare(b.cid));
  content(`${title('✅', 'Duyệt điểm')}<div class="notice">Sau khi giáo viên nhập điểm và chốt, Ban giám hiệu duyệt thì điểm mới hiển thị cho học sinh. Bản chỉnh sửa sau hạn sẽ kèm lý do giải trình.</div>
  <div class="card"><div class="table-wrap"><table><thead><tr><th>Lớp</th><th>Môn</th><th>HK</th><th>Giáo viên</th><th>Số HS</th><th class="left">Lý do giải trình</th><th>Thao tác</th></tr></thead><tbody>
  ${pg.map((g, i) => { const a = DB.assign.find(x => x.classId === g.cid && x.sub === g.sub && x.hk === g.hk); const reasons = [...new Set(g.keys.map(k => DB.scores[k].reason).filter(Boolean))].join('; ');
    return `<tr><td>${g.cid}</td><td>${esc(subj(g.sub).name)}</td><td>${g.hk}</td><td>${esc(teacherName(a && a.teacher))}</td><td>${g.keys.length}</td><td class="left">${esc(reasons || '—')}</td>
    <td><button class="btn btn-sm btn-info" onclick="A.previewGroup(${i})">👁️ Xem</button> <button class="btn btn-sm btn-success" onclick="A.approve(${i})">✔ Duyệt</button> <button class="btn btn-sm btn-danger" onclick="A.reject(${i})">✖ Từ chối</button></td></tr>`; }).join('') || '<tr><td colspan="7">Không có bảng điểm nào chờ duyệt 🎉</td></tr>'}
  </tbody></table></div></div>`);
  A._pg = pg;
};
A.previewGroup = i => {
  const g = A._pg[i], R = rules();
  modal(`👁️ Lớp ${g.cid} – ${esc(subj(g.sub).name)} – HK${g.hk}`, `<div class="table-wrap"><table><thead><tr><th>Mã</th><th class="left">Họ tên</th>${Array.from({ length: R.txCols }, (_, k) => `<th>TX${k + 1}</th>`).join('')}<th>GK</th><th>CK</th><th>ĐTB</th><th>Điểm đã duyệt trước</th></tr></thead><tbody>
  ${g.keys.map(k => { const [sid] = k.split('|'), r = DB.scores[k], d = r.draft; return `<tr><td>${sid}</td><td class="left">${esc(stu(sid).name)}</td>${Array.from({ length: R.txCols }, (_, x) => `<td>${fmt((d.tx || [])[x])}</td>`).join('')}<td>${fmt(d.gk)}</td><td>${fmt(d.ck)}</td><td><b>${fmt(calcAvg(d))}</b></td><td>${r.pub ? fmt(calcAvg(r.pub)) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`);
};
A.approve = i => {
  const g = A._pg[i];
  g.keys.forEach(k => { const r = DB.scores[k]; if (r.status !== 'pending') return; r.pub = clone(r.draft); r.status = 'approved'; r.rejectReason = ''; r.approvedBy = S.ref; r.approvedAt = todayISO(); });
  addLog({ by: S.ref, byName: S.name, cid: g.cid, sub: g.sub, hk: g.hk, note: `BGH duyệt ${g.keys.length} bảng điểm lớp ${g.cid}` });
  saveDB(); toast('Đã duyệt và chốt điểm ✔'); go('duyet');
};
A.reject = i => modal('✖ Từ chối bảng điểm', '<textarea id="rj" rows="4" style="width:100%" placeholder="Nêu lý do để giáo viên chỉnh sửa..."></textarea>', 'Từ chối', () => {
  const t = val('rj').trim(); if (!t) { toast('Hãy nhập lý do từ chối', 'err'); return false; }
  const g = A._pg[i]; g.keys.forEach(k => { DB.scores[k].status = 'rejected'; DB.scores[k].rejectReason = t; });
  addLog({ by: S.ref, byName: S.name, cid: g.cid, sub: g.sub, hk: g.hk, note: `BGH từ chối lớp ${g.cid}: ${t}` }); saveDB(); toast('Đã từ chối, giáo viên sẽ chỉnh sửa lại', 'info'); go('duyet');
}, 'btn-danger');

/* ============================== QUẢN TRỊ VIÊN ============================== */
PAGES.admin.home = () => content(`${title('🏠', 'Tổng quan – Quản trị viên')}
  <div class="grid-cards"><div class="stat s-blue">Tài khoản<b>${DB.users.length}</b></div><div class="stat s-green">Học sinh<b>${DB.students.length}</b></div><div class="stat s-purple">Giáo viên<b>${DB.teachers.length}</b></div>
  <div class="stat s-orange">Lớp<b>${DB.classes.length}</b></div><div class="stat s-red">Tài khoản bị khóa<b>${DB.users.filter(u => u.locked).length}</b></div></div>
  <div class="card"><h3>⚡ Truy cập nhanh</h3><div class="shortcuts">
  <button class="btn btn-primary" onclick="go('taikhoan')"><span>🔑</span>Tài khoản</button><button class="btn btn-success" onclick="go('hocsinh')"><span>🧑‍🎓</span>Học sinh</button>
  <button class="btn btn-purple" onclick="go('phancong')"><span>🗂️</span>Phân công</button><button class="btn btn-warn" onclick="go('kyhoc')"><span>🗓️</span>Năm học & học kỳ</button></div></div>
  <div class="notice warn">⚠️ Quản trị viên và Ban giám hiệu <b>không</b> có quyền nhập/sửa điểm – chỉ giáo viên bộ môn được tác động lên điểm.</div>`);

PAGES.admin.taikhoan = () => {
  const f = state.uf || { q: '', role: '' };
  const list = DB.users.filter(u => (!f.role || u.role === f.role) && (u.username + ' ' + u.name).toLowerCase().includes(f.q.toLowerCase())).slice(0, 200);
  content(`${title('🔑', 'Quản lý tài khoản & phân quyền')}<div class="card"><div class="toolbar">
  <input placeholder="🔍 Tìm tài khoản / tên" value="${esc(f.q)}" oninput="state.uf={q:this.value,role:state.uf?state.uf.role:''};A.keepFocus('taikhoan')">
  <select onchange="state.uf={q:state.uf?state.uf.q:'',role:this.value};go('taikhoan')">${opts([['', 'Tất cả vai trò'], ...Object.entries(ROLE_NAME)], f.role)}</select><span class="grow"></span>
  <button class="btn btn-purple" onclick="A.addParent()">➕ Thêm phụ huynh</button> <button class="btn btn-success" onclick="A.addTeacher()">➕ Thêm giáo viên</button></div>
  <div class="table-wrap"><table><thead><tr><th class="left">Tên đăng nhập</th><th class="left">Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>
  ${list.map(u => `<tr><td class="left"><b>${esc(u.username)}</b></td><td class="left">${esc(u.name)}</td>
  <td>${u.role === 'hs' || u.role === 'ph' || u.role === 'gv' ? ROLE_NAME[u.role] : `<select onchange="A.setRole('${u.username}',this.value)">${opts([['bgh', 'Ban giám hiệu'], ['admin', 'Quản trị viên']], u.role)}</select>`}</td>
  <td>${u.locked ? '<span class="badge b-kem">Đã khóa</span>' : '<span class="badge b-tot">Hoạt động</span>'}</td>
  <td><button class="btn btn-sm btn-warn" onclick="A.resetPw('${u.username}')">🔄 Cấp lại MK</button>${u.role === 'gv' ? ` <button class="btn btn-sm btn-info" onclick="A.editTeacher('${u.ref}')">✏️ Sửa</button> <button class="btn btn-sm btn-danger" onclick="A.delTeacher('${u.ref}')">🗑️ Xóa</button>` : ''} <button class="btn btn-sm ${u.locked ? 'btn-success' : 'btn-danger'}" onclick="A.toggleLock('${u.username}')">${u.locked ? '🔓 Mở khóa' : '🔒 Khóa'}</button></td></tr>`).join('')}
  </tbody></table></div><p><small>Hiển thị tối đa 200 tài khoản. Mật khẩu cấp lại mặc định: 123.</small></p></div>`);
};
A.keepFocus = p => { go(p); const i = document.querySelector('.toolbar input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
A.setRole = (u, r) => { const x = DB.users.find(a => a.username === u); if (x.username === S.username && r !== 'admin') { toast('Không thể tự hạ quyền chính mình', 'err'); return go('taikhoan'); } x.role = r; saveDB(); toast('Đã cập nhật phân quyền'); };
A.resetPw = u => { if (confirm('Cấp lại mật khẩu về 123 cho ' + u + '?')) { DB.users.find(a => a.username === u).password = '123'; saveDB(); toast('Đã cấp lại mật khẩu: 123'); } };
A.toggleLock = u => { const x = DB.users.find(a => a.username === u); if (x.username === S.username) return toast('Không thể khóa chính mình', 'err'); x.locked = !x.locked; saveDB(); go('taikhoan'); };
A.addParent = () => modal('➕ Thêm phụ huynh', `<div class="form-grid"><label>Họ và tên phụ huynh<input id="pn"></label><label>Mã học sinh con (cách nhau bằng dấu phẩy)<input id="pk" placeholder="VD: C101, C102"></label></div><p><small>Tài khoản được tạo tự động, mật khẩu mặc định 123. Mỗi phụ huynh phải liên kết ít nhất một học sinh.</small></p>`, 'Thêm', () => {
  const name = val('pn').trim();
  const ids = [...new Set(val('pk').split(',').map(x => x.trim().toUpperCase()).filter(Boolean))];
  if (!name) { toast('Nhập họ tên phụ huynh', 'err'); return false; }
  if (!ids.length || ids.some(x => !stu(x))) { toast('Mã học sinh không tồn tại hoặc để trống', 'err'); return false; }
  let id = 'PH' + ids[0], k = 1;
  while (DB.users.some(u => u.username === id)) id = 'PH' + ids[0] + '-' + (++k);
  DB.parents.push({ id, name }); DB.users.push({ username: id, password: '123', role: 'ph', name, ref: id, locked: false });
  ids.forEach(sid => DB.links.push({ sid, pid: id })); saveDB(); toast('Đã tạo tài khoản ' + id); go('taikhoan');
});
A.editTeacher = id => {
  const t = tea(id);
  modal('✏️ Sửa giáo viên ' + id, `<div class="form-grid"><label>Họ và tên<input id="tn" value="${esc(t.name)}"></label></div>`, 'Lưu', () => {
    const n = val('tn').trim(); if (!n) { toast('Nhập họ tên', 'err'); return false; }
    t.name = n; DB.users.find(u => u.ref === id).name = n; saveDB(); toast('Đã cập nhật giáo viên'); go('taikhoan');
  });
};
A.delTeacher = id => {
  if (DB.assign.some(a => a.teacher === id)) return toast('Giáo viên đang có phân công, hãy đổi phân công trước', 'err');
  if (DB.classes.some(c => c.gvcn === id)) return toast('Giáo viên đang là GVCN, hãy đổi GVCN trước', 'err');
  if (!confirm('Xóa giáo viên ' + id + '?')) return;
  DB.teachers = DB.teachers.filter(t => t.id !== id); DB.users = DB.users.filter(u => u.ref !== id); saveDB(); toast('Đã xóa giáo viên'); go('taikhoan');
};
A.addTeacher = () => modal('➕ Thêm giáo viên', `<div class="form-grid"><label>Họ và tên<input id="tn"></label></div><p><small>Tài khoản được tạo tự động, mật khẩu mặc định 123.</small></p>`, 'Thêm', () => {
  const n = val('tn').trim(); if (!n) { toast('Nhập họ tên', 'err'); return false; }
  let k = DB.teachers.length + 1, id; do { id = 'gv' + pad(k++); } while (DB.users.some(u => u.username === id));
  DB.teachers.push({ id, name: n }); DB.users.push({ username: id, password: '123', role: 'gv', name: n, ref: id, locked: false }); saveDB(); toast('Đã tạo tài khoản ' + id); go('taikhoan');
});

PAGES.admin.hocsinh = () => {
  const q = (state.sq || '').toLowerCase(), cf = state.sc || '';
  const list = DB.students.filter(s => (!cf || s.classId === cf) && (s.id + ' ' + s.name).toLowerCase().includes(q));
  content(`${title('🧑‍🎓', 'Danh sách học sinh')}<div class="card"><div class="toolbar">
  <input placeholder="🔍 Tìm mã / tên" value="${esc(state.sq || '')}" oninput="state.sq=this.value;A.keepFocus('hocsinh')">
  <select onchange="state.sc=this.value;go('hocsinh')">${opts([['', 'Tất cả lớp'], ...DB.classes.map(c => [c.id, 'Lớp ' + c.id])], cf)}</select><span class="grow"></span>
  <button class="btn btn-success" onclick="A.studentForm()">➕ Thêm học sinh</button></div>
  <div class="table-wrap"><table><thead><tr><th>Mã HS</th><th class="left">Họ tên</th><th>Lớp</th><th>STT</th><th>Ngày sinh</th><th>Giới tính</th><th>Thao tác</th></tr></thead><tbody>
  ${list.map(s => `<tr><td><b>${s.id}</b></td><td class="left">${esc(s.name)}${s.trangThai === 'Nghỉ học' ? ' <small>(nghỉ học)</small>' : ''}</td><td>${s.classId}</td><td>${s.stt}</td><td>${fmtDate(s.dob)}</td><td>${s.gender}</td>
  <td><button class="btn btn-sm btn-info" onclick="A.studentForm('${s.id}')">✏️ Sửa</button> <button class="btn btn-sm btn-gray" onclick="A.toggleStudent('${s.id}')">${s.trangThai === 'Nghỉ học' ? '▶ Đang học' : '⏸ Nghỉ học'}</button> <button class="btn btn-sm btn-danger" onclick="A.delStudent('${s.id}')">🗑️ Xóa</button></td></tr>`).join('')}
  </tbody></table></div><p><small>Mã học sinh = [C: lớp 10 · B: lớp 11 · A: lớp 12] + số lớp + STT (2 chữ số). VD: C124 = lớp 10-1, STT 24. Mật khẩu mặc định: 123.</small></p></div>`);
};
A.studentForm = id => {
  const s = id ? stu(id) : { name: '', dob: '2011-01-01', gender: 'Nam', classId: DB.classes[0] && DB.classes[0].id };
  modal(id ? '✏️ Sửa học sinh ' + id : '➕ Thêm học sinh', `<div class="form-grid"><label>Họ và tên<input id="sn" value="${esc(s.name)}"></label><label>Ngày sinh<input id="sd" type="date" value="${s.dob}"></label>
  <label>Giới tính<select id="sg">${opts([['Nam', 'Nam'], ['Nữ', 'Nữ']], s.gender)}</select></label>
  <label>Lớp<select id="sc">${opts(DB.classes.map(c => [c.id, c.id]), s.classId)}</select></label></div>`, 'Lưu', () => {
    const n = val('sn').trim(); if (!n || !val('sd')) { toast('Nhập đủ họ tên và ngày sinh', 'err'); return false; }
    if (id) {
      const nc = val('sc');
      if (nc && nc !== s.classId) { // Chuyển lớp (RB9: không vượt sĩ số tối đa)
        if (activeOf(nc).length >= MAX_SI_SO) { toast('Lớp đã đủ sĩ số tối đa ' + MAX_SI_SO + ' học sinh', 'err'); return false; }
        const oc = s.classId; s.classId = nc; s.stt = Math.max(0, ...studentsOf(nc).filter(x => x.id !== id).map(x => x.stt)) + 1;
        addLog({ by: S.ref, byName: S.name, sid: id, sname: s.name, note: `Chuyển lớp ${oc} → ${nc}` });
      }
      Object.assign(s, { name: n, dob: val('sd'), gender: val('sg') }); DB.users.find(u => u.ref === id && u.role === 'hs').name = n;
    }
    else {
      if (activeOf(val('sc')).length >= MAX_SI_SO) { toast('Lớp đã đủ sĩ số tối đa ' + MAX_SI_SO + ' học sinh', 'err'); return false; }
      const c = cls(val('sc')), stt = Math.max(0, ...studentsOf(c.id).map(x => x.stt)) + 1, nid = GRADE_LETTER[c.grade] + c.num + pad(stt);
      DB.students.push({ id: nid, stt, classId: c.id, name: n, dob: val('sd'), gender: val('sg') });
      DB.users.push({ username: nid, password: '123', role: 'hs', name: n, ref: nid, locked: false });
      const pid = 'PH' + nid;
      DB.parents.push({ id: pid, name: 'Phụ huynh ' + n }); DB.users.push({ username: pid, password: '123', role: 'ph', name: 'Phụ huynh ' + n, ref: pid, locked: false });
      DB.links.push({ sid: nid, pid }); toast('Đã tạo học sinh ' + nid + ', tài khoản phụ huynh ' + pid);
    }
    saveDB(); go('hocsinh');
  });
};
A.toggleStudent = id => {
  const s = stu(id), now = s.trangThai === 'Nghỉ học' ? 'Đang học' : 'Nghỉ học';
  s.trangThai = now; addLog({ by: S.ref, byName: S.name, sid: id, sname: s.name, note: `Đặt trạng thái học sinh: ${now}` });
  saveDB(); toast('Đã cập nhật trạng thái học sinh'); go('hocsinh');
};
A.delStudent = id => {
  if (hasScores(id)) return toast('Học sinh đã có dữ liệu điểm, không thể xóa', 'err');
  if (!confirm('Xóa học sinh ' + id + '?')) return;
  // Phụ huynh chỉ còn liên kết với học sinh này sẽ bị xóa cùng, để không vi phạm RB10
  const orphans = parentsOf(id).filter(p => childrenOf(p.id).length <= 1).map(p => p.id);
  DB.students = DB.students.filter(s => s.id !== id); DB.links = DB.links.filter(l => l.sid !== id);
  DB.parents = DB.parents.filter(p => !orphans.includes(p.id));
  DB.users = DB.users.filter(u => u.ref !== id && !orphans.includes(u.ref));
  saveDB(); toast('Đã xóa học sinh ' + id + (orphans.length ? ' và tài khoản phụ huynh liên quan' : '')); go('hocsinh');
};

PAGES.admin.lop = () => content(`${title('🏫', 'Lớp học & giáo viên chủ nhiệm')}<div class="card"><div class="toolbar"><span class="grow"></span><button class="btn btn-success" onclick="A.addClass()">➕ Thêm lớp</button></div>
  <div class="table-wrap"><table><thead><tr><th>Lớp</th><th>Khối</th><th>Sĩ số</th><th>Giáo viên chủ nhiệm</th><th>Thao tác</th></tr></thead><tbody>
  ${DB.classes.map(c => `<tr><td><b>${c.id}</b></td><td>${c.grade}</td><td>${activeOf(c.id).length}</td><td><select onchange="A.setGvcn('${c.id}',this.value)">${opts([['', '— Chưa có —'], ...DB.teachers.map(t => [t.id, t.name])], c.gvcn)}</select></td>
  <td><button class="btn btn-sm btn-danger" onclick="A.delClass('${c.id}')">🗑️ Xóa</button></td></tr>`).join('')}</tbody></table></div></div>`);
A.setGvcn = (c, t) => { cls(c).gvcn = t; saveDB(); toast('Đã cập nhật GVCN'); };
A.addClass = () => modal('➕ Thêm lớp', `<div class="form-grid"><label>Khối<select id="cg">${opts([[10, 'Khối 10'], [11, 'Khối 11'], [12, 'Khối 12']], 10)}</select></label><label>Số lớp<input id="cn" type="number" min="1" value="1"></label></div>`, 'Thêm', () => {
  const g = +val('cg'), n = +val('cn'), id = `${g}-${n}`; if (!n || cls(id)) { toast('Lớp đã tồn tại hoặc không hợp lệ', 'err'); return false; }
  DB.classes.push({ id, grade: g, num: n, gvcn: '' }); DB.subjects.forEach(s => [1, 2].forEach(hk => { const a = DB.assign.find(x => x.sub === s.id && x.hk === hk); if (a) DB.assign.push({ classId: id, sub: s.id, hk, teacher: a.teacher }); })); saveDB(); go('lop');
});
A.delClass = id => { if (studentsOf(id).length) return toast('Lớp còn học sinh, không thể xóa', 'err'); if (DB.assign.some(a => a.classId === id)) return toast('Lớp còn phân công giảng dạy, hãy xóa phân công trước', 'err'); DB.classes = DB.classes.filter(c => c.id !== id); DB.assign = DB.assign.filter(a => a.classId !== id); saveDB(); go('lop'); };

PAGES.admin.mon = () => content(`${title('📚', 'Môn học')}<div class="card"><div class="toolbar"><input id="ms" placeholder="Tên môn học mới"><input id="mh" type="number" min="0.5" step="0.5" value="1" title="Hệ số môn" style="width:120px"><input id="mt" type="number" min="1" value="2" title="Số tiết" style="width:110px"><button class="btn btn-success" onclick="A.addSubject()">➕ Thêm môn</button></div>
  <div class="table-wrap"><table><thead><tr><th>Mã môn</th><th class="left">Tên môn</th><th>Hệ số</th><th>Số tiết</th><th>Thao tác</th></tr></thead><tbody>${DB.subjects.map(s => `<tr><td>${s.id}</td><td class="left">${esc(s.name)}</td><td>${s.heSoMon || 1}</td><td>${s.soTiet || 2}</td><td><button class="btn btn-sm btn-info" onclick="A.editSubject('${s.id}')">✏️ Sửa</button> <button class="btn btn-sm btn-danger" onclick="A.delSubject('${s.id}')">🗑️ Xóa</button></td></tr>`).join('')}</tbody></table></div></div>`);
A.editSubject = id => {
  const s = subj(id);
  modal('✏️ Sửa môn học', `<div class="form-grid"><label>Tên môn<input id="en" value="${esc(s.name)}"></label><label>Hệ số môn<input id="eh" type="number" min="0.5" step="0.5" value="${s.heSoMon || 1}"></label><label>Số tiết<input id="et" type="number" min="1" value="${s.soTiet || 2}"></label></div>`, 'Lưu', () => {
    const n = val('en').trim(), hs = Number(val('eh'));
    if (!n) { toast('Nhập tên môn', 'err'); return false; }
    if (!(hs > 0)) { toast('Hệ số môn phải lớn hơn 0', 'err'); return false; }
    const st = Number(val('et')); if (!(st > 0)) { toast('Số tiết phải lớn hơn 0', 'err'); return false; }
    s.name = n; s.heSoMon = hs; s.soTiet = st; saveDB(); toast('Đã cập nhật môn học'); go('mon');
  });
};
A.addSubject = () => {
  const n = val('ms').trim(); if (!n) return toast('Nhập tên môn', 'err');
  const hs = Number(val('mh')); if (!(hs > 0)) return toast('Hệ số môn phải lớn hơn 0', 'err');
  const st = Number(val('mt')); if (!(st > 0)) return toast('Số tiết phải lớn hơn 0', 'err');
  const id = n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '') || 'mon' + Date.now();
  if (subj(id)) return toast('Môn học đã tồn tại', 'err'); DB.subjects.push({ id, name: n, heSoMon: hs, soTiet: st }); saveDB(); go('mon');
};
A.delSubject = id => { if (DB.assign.some(a => a.sub === id) || Object.keys(DB.scores).some(k => k.split('|')[1] === id)) return toast('Môn học đang có phân công hoặc điểm, không thể xóa', 'err'); if (!confirm('Xóa môn học này?')) return; DB.subjects = DB.subjects.filter(s => s.id !== id); DB.assign = DB.assign.filter(a => a.sub !== id); Object.keys(DB.scores).filter(k => k.split('|')[1] === id).forEach(k => delete DB.scores[k]); saveDB(); go('mon'); };

PAGES.admin.phancong = () => {
  const cf = state.pc || '', hk = state.pchk || 1;
  const list = DB.assign.filter(a => (!cf || a.classId === cf) && a.hk === hk).sort((a, b) => a.classId.localeCompare(b.classId));
  content(`${title('🗂️', 'Phân công giảng dạy')}<div class="card"><div class="toolbar">
  <select onchange="state.pc=this.value;go('phancong')">${opts([['', 'Tất cả lớp'], ...DB.classes.map(c => [c.id, 'Lớp ' + c.id])], cf)}</select>
  <select onchange="state.pchk=+this.value;go('phancong')">${opts([[1, 'Học kỳ 1'], [2, 'Học kỳ 2']], hk)}</select><span class="grow"></span>
  <button class="btn btn-success" onclick="A.addAssign()">➕ Thêm phân công</button></div>
  <div class="table-wrap"><table><thead><tr><th>Lớp</th><th>Môn</th><th>Học kỳ</th><th>Giáo viên phụ trách</th><th>Thao tác</th></tr></thead><tbody>
  ${list.map(a => `<tr><td>${a.classId}</td><td>${esc(subj(a.sub).name)}</td><td>HK${a.hk}</td><td><select onchange="A.chgAssign('${a.classId}','${a.sub}',${a.hk},this.value)">${opts(DB.teachers.map(t => [t.id, t.name]), a.teacher)}</select></td>
  <td><button class="btn btn-sm btn-danger" onclick="A.delAssign('${a.classId}','${a.sub}',${a.hk})">🗑️</button></td></tr>`).join('') || '<tr><td colspan="5">Chưa có phân công</td></tr>'}</tbody></table></div></div>`);
};
A.chgAssign = (c, s, hk, t) => { DB.assign.find(a => a.classId === c && a.sub === s && a.hk === hk).teacher = t; saveDB(); toast('Đã đổi giáo viên'); };
A.delAssign = (c, s, hk) => {
  if (gradedGroup(c, s, hk)) return toast('Lớp–môn này đã có điểm trong học kỳ, không thể xóa phân công', 'err');
  DB.assign = DB.assign.filter(a => !(a.classId === c && a.sub === s && a.hk === hk)); saveDB(); go('phancong');
};
A.addAssign = () => modal('➕ Thêm phân công', `<div class="form-grid"><label>Lớp<select id="pl">${opts(DB.classes.map(c => [c.id, c.id]), '')}</select></label><label>Môn<select id="pm">${opts(DB.subjects.map(s => [s.id, s.name]), '')}</select></label>
  <label>Học kỳ<select id="ph">${opts([[1, 'Học kỳ 1'], [2, 'Học kỳ 2']], state.pchk || 1)}</select></label><label>Giáo viên<select id="pt">${opts(DB.teachers.map(t => [t.id, t.name]), '')}</select></label></div>`, 'Thêm', () => {
  const cid = val('pl'), sb = val('pm'), hk = +val('ph');
  if (DB.assign.some(a => a.classId === cid && a.sub === sb && a.hk === hk)) { toast('Lớp–môn này đã được phân công trong học kỳ đã chọn', 'err'); return false; }
  DB.assign.push({ classId: cid, sub: sb, hk, teacher: val('pt') }); saveDB(); toast('Đã thêm phân công'); go('phancong');
});

PAGES.admin.kyhoc = () => content(`${title('🗓️', 'Năm học & học kỳ')}
  <div class="card"><h3>Năm học hiện hành</h3><div class="toolbar"><input id="yr" value="${esc(DB.settings.year)}"><button class="btn btn-success" onclick="DB.settings.year=val('yr');saveDB();$('#yearChip').textContent='Năm học '+DB.settings.year;toast('Đã lưu năm học')">💾 Lưu</button></div></div>
  ${[1, 2].map(hk => `<div class="card"><h3>Học kỳ ${hk}</h3>
  <div class="form-grid"><label>Ngày bắt đầu<input type="date" id="hs${hk}" value="${hkSet(hk).start}"></label><label>Ngày kết thúc<input type="date" id="he${hk}" value="${hkSet(hk).end}"></label></div><br>
  <button class="btn btn-success" onclick="A.saveWindow(${hk})">💾 Lưu học kỳ ${hk}</button></div>`).join('')}`);
A.saveWindow = hk => {
  const s = val('hs' + hk), e = val('he' + hk);
  if (!s || !e || s >= e) return toast('Ngày kết thúc phải sau ngày bắt đầu', 'err');   // RB2
  const o = hkSet(hk === 1 ? 2 : 1);
  if (s <= o.end && o.start <= e) return toast('Thời gian học kỳ không được chồng lấn với học kỳ còn lại', 'err');   // RB4
  hkSet(hk).start = s; hkSet(hk).end = e; addLog({ by: S.ref, byName: S.name, hk, note: `Đặt thời gian HK${hk}: ${fmtDate(s)} → ${fmtDate(e)}` }); saveDB(); toast('Đã lưu học kỳ');
};

/* ----------------------------- KHỞI ĐỘNG ----------------------------- */
loadDB();
const saved = sessionStorage.getItem('ht_user');
if (saved) { const u = DB.users.find(x => x.username === saved); if (u && !u.locked) { S = u; enterApp(); } }