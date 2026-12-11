'use strict';
/* =====================================================================
   HỆ THỐNG QUẢN LÝ KẾT QUẢ HỌC TẬP – THPT HÀN THUYÊN
   Giao diện web. Mọi dữ liệu đọc/ghi qua API của server.py → SQL Server (database.sql)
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
const ROLE_NAME = { hs: 'Học sinh', gv: 'Giáo viên', bgh: 'Ban giám hiệu', admin: 'Quản trị viên' };
const STATUS_NAME = { draft: 'Nháp', pending: 'Chờ phê duyệt', approved: 'Đã duyệt', rejected: 'Bị trả về' };
const MAX_SI_SO = 45; // Sĩ số tối đa mỗi lớp (RB9)

let DB, S = null;
const state = { page: 'home', hk: 1, asg: '', cls: '', view: 'hk' };

/* ----------------------------- KẾT NỐI MÁY CHỦ ----------------------------- */
// Giao diện không tự lưu dữ liệu: mỗi thao tác gọi /api/act/..., sau đó tải lại toàn bộ dữ liệu từ CSDL.
let TOKEN = sessionStorage.getItem('ht_token') || '';

async function api(path, body) {
  let res;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': TOKEN },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch (e) {
    throw new Error('Không kết nối được máy chủ. Hãy kiểm tra uvicorn đang chạy.');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* phản hồi không phải JSON */ }
  if (!res.ok) {
    let msg = data && data.detail;
    if (Array.isArray(msg)) msg = 'Dữ liệu gửi lên không hợp lệ';
    msg = msg || `Lỗi máy chủ (${res.status})`;
    if (res.status === 401 && path !== '/api/login') endSession();   // hết phiên hoặc tài khoản bị khóa
    throw new Error(msg);
  }
  return data;
}

// Tải toàn bộ dữ liệu người dùng được phép xem (server đã lọc theo vai trò)
async function loadDB() { DB = await api('/api/data'); S = DB.me; }

// Gửi một thao tác ghi, tải lại dữ liệu rồi vẽ lại trang hiện tại. Trả về true/false.
async function act(name, body, okMsg) {
  try {
    await api('/api/act/' + name, body);
    await loadDB();
  } catch (e) {
    toast(e.message, 'err');
    return false;
  }
  if (okMsg) toast(okMsg);
  go(state.page);
  return true;
}

function endSession() {
  TOKEN = ''; S = null; DB = null; sessionStorage.removeItem('ht_token');
  closeModal();
  $('#appView').hidden = true; $('#loginView').hidden = false; $('#lgPass').value = '';
  document.body.classList.remove('nav-open');
}

/* ----------------------------- TRUY VẤN ----------------------------- */
const subj = id => DB.subjects.find(x => x.id === id);
const cls = id => DB.classes.find(x => x.id === id);
const stu = id => DB.students.find(x => x.id === id);
const tea = id => DB.teachers.find(x => x.id === id);
const studentsOf = cid => DB.students.filter(s => s.classId === cid).sort((a, b) => a.stt - b.stt);
const rec = (sid, sub, hk) => DB.scores[`${sid}|${sub}|${hk}`];
const rules = () => DB.settings.rules;
const hkSet = hk => DB.settings.hk[hk];
const hasApproved = (cid, sub, hk) => studentsOf(cid).some(s => (rec(s.id, sub, hk) || {}).status === 'approved');
const isGvcn = () => DB.classes.some(c => c.gvcn === S.ref);
const teacherName = id => (tea(id) || {}).name || '—';
const hsOf = id => (subj(id) && subj(id).heSoMon) || 1;                 // hệ số môn (MonHoc.heSoMon)
const assignsFor = (teacherId, hk) => DB.assign.filter(a => a.teacher === teacherId && a.hk === hk);
const teacherOf = (cid, sub, hk) => { const a = DB.assign.find(x => x.classId === cid && x.sub === sub && x.hk === hk); return a ? a.teacher : ''; };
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
  if (onOk) $('#mdOk').onclick = async () => {
    const b = $('#mdOk'); b.disabled = true;        // chặn bấm hai lần khi đang chờ máy chủ
    let r;
    try { r = await onOk(); } finally { b.disabled = false; }
    if (r !== false) closeModal();                  // onOk trả false (lỗi) thì giữ hộp thoại để sửa
  };
}
const closeModal = () => { $('#modalRoot').innerHTML = ''; };
const val = id => ($('#' + id) || {}).value;
const opts = (arr, sel) => arr.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const hkSelect = (withYear = false) => `<select onchange="A.setHk(this.value)">${opts([[1, 'Học kỳ 1'], [2, 'Học kỳ 2']].concat(withYear ? [[3, 'Cả năm']] : []), state.hk)}</select>`;
const content = html => { $('#content').innerHTML = html; };
const title = (icon, t) => `<div class="page-title">${icon} ${t}</div>`;

/* ----------------------------- ĐĂNG NHẬP ----------------------------- */
const MENU = {
  hs: [['home', '🏠', 'Trang chủ'], ['kqht', '📊', 'Kết quả học tập'], ['info', '👤', 'Thông tin cá nhân']],
  gv: [['home', '🏠', 'Trang chủ'], ['nhapdiem', '✏️', 'Nhập điểm'], ['capnhat', '🔧', 'Cập nhật điểm'], ['bangdiem', '📋', 'Bảng điểm & tra cứu'], ['chunhiem', '👨‍🏫', 'Lớp chủ nhiệm'], ['lichsu', '🕘', 'Lịch sử sửa điểm']],
  bgh: [['home', '🏠', 'Trang chủ'], ['duyet', '✅', 'Duyệt điểm'], ['lichsu', '🕘', 'Lịch sử sửa điểm']],
  admin: [['home', '🏠', 'Trang chủ'], ['taikhoan', '🔑', 'Tài khoản & phân quyền'], ['hocsinh', '🧑‍🎓', 'Học sinh'], ['giaovien', '👩‍🏫', 'Giáo viên'], ['lop', '🏫', 'Lớp học'], ['mon', '📚', 'Môn học'], ['phancong', '🗂️', 'Phân công giảng dạy'], ['kyhoc', '🗓️', 'Năm học & học kỳ'], ['lichsu', '🕘', 'Lịch sử sửa điểm']]
};

const A = {};
A.login = async e => {
  e.preventDefault();
  const btn = document.querySelector('#loginView button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const r = await api('/api/login', { username: val('lgUser').trim(), password: val('lgPass') });
    TOKEN = r.token; sessionStorage.setItem('ht_token', TOKEN);
    await loadDB();
  } catch (err) {
    toast(err.message, 'err');
    return;
  } finally {
    if (btn) btn.disabled = false;
  }
  state.page = 'home'; state.hk = 1; enterApp();
};
A.logout = () => { if (TOKEN) api('/api/logout', {}).catch(() => {}); endSession(); };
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
const PAGES = { hs: {}, gv: {}, bgh: {}, admin: {} };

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
  ${as.map(a => `<tr><td>${a.classId}</td><td>${esc(subj(a.sub).name)}</td><td>${studentsOf(a.classId).length}</td><td><button class="btn btn-sm btn-success" onclick="state.asg='${a.classId}|${a.sub}';go('nhapdiem')">✏️ Nhập điểm</button>${hasApproved(a.classId, a.sub, state.hk) ? ` <button class="btn btn-sm btn-warn" onclick="state.asg='${a.classId}|${a.sub}';go('capnhat')">🔧 Cập nhật điểm</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4">Chưa được phân công</td></tr>'}
  </tbody></table></div>${isGvcn() ? `<p>👨‍🏫 Bạn là GVCN lớp <b>${DB.classes.filter(c => c.gvcn === S.ref).map(c => c.id).join(', ')}</b>. <a href="#" onclick="go('chunhiem');return false">Xem thống kê lớp</a></p>` : ''}</div>`);
};
window.state = state;

function scorePage(mode) {
  const upd = mode === 'capnhat', ic = upd ? '🔧' : '✏️', ttl = upd ? 'Cập nhật điểm' : 'Nhập điểm';
  const all = myAssign();
  if (!all.length) return content(title(ic, ttl) + '<div class="notice warn">Bạn chưa được phân công giảng dạy.</div>');
  // Cập nhật điểm: chỉ các lớp–môn đã có bảng điểm được BGH duyệt
  const as = upd ? all.filter(a => hasApproved(a.classId, a.sub, state.hk)) : all;
  if (!as.length) return content(`${title(ic, ttl)}<div class="card"><div class="toolbar">${hkSelect()}</div><div class="notice warn">Học kỳ này chưa có bảng điểm nào đã được Ban giám hiệu duyệt để cập nhật. Điểm chưa duyệt được sửa ở mục Nhập điểm.</div></div>`);
  if (!as.some(a => `${a.classId}|${a.sub}` === state.asg)) state.asg = `${as[0].classId}|${as[0].sub}`;
  const R = rules(), [cid, sb] = state.asg.split('|');
  const sel = `<select onchange="state.asg=this.value;go('${mode}')">${opts(as.map(a => [`${a.classId}|${a.sub}`, `Lớp ${a.classId} – ${subj(a.sub).name}`]), state.asg)}</select>${hkSelect()}`;
  const note = upd
    ? `<div class="notice warn">Bạn đang cập nhật điểm <b>đã được duyệt</b>. Khi lưu thay đổi, hệ thống yêu cầu nhập lý do giải trình, ghi vào lịch sử sửa điểm và chuyển bảng điểm về trạng thái <b>Chờ phê duyệt</b> để Ban giám hiệu duyệt lại. Trong thời gian chờ duyệt, học sinh vẫn thấy điểm đã duyệt trước đó.</div>`
    : `<div class="notice">Thang điểm 0–10 · ${R.txCols} cột thường xuyên (hệ số ${R.wTx}) · Giữa kỳ (hệ số ${R.wGk}) · Cuối kỳ (hệ số ${R.wCk}). Điểm chỉ hiển thị cho học sinh sau khi BGH duyệt.${hasApproved(cid, sb, state.hk) ? ' Bảng điểm đã duyệt được sửa ở mục <a href="#" onclick="go(\'capnhat\');return false">Cập nhật điểm</a>.' : ''}</div>`;
  const btns = upd
    ? `<button class="btn btn-warn" onclick="A.saveScores(false)">💾 Lưu cập nhật & gửi duyệt lại</button>`
    : `<button class="btn btn-warn" onclick="A.saveScores(false)">💾 Lưu điểm</button><button class="btn btn-success" onclick="A.saveScores(true)">📨 Chốt & gửi BGH duyệt</button>`;
  const logs = upd ? DB.logs.filter(l => l.cid === cid && l.sub === sb && l.hk === state.hk).slice(0, 10) : [];
  content(`${title(ic, ttl)}
  <div class="card"><div class="toolbar">${sel}<span class="grow"></span>${btns}</div>${note}
  <div class="table-wrap"><table><thead><tr><th>STT</th><th>Mã HS</th><th class="left">Họ và tên</th>${Array.from({ length: R.txCols }, (_, i) => `<th>TX${i + 1}</th>`).join('')}<th>GK</th><th>CK</th><th>ĐTB</th><th>Trạng thái</th></tr></thead><tbody id="scBody">${scoreRows()}</tbody></table></div></div>
  ${upd ? `<div class="card"><h3>🕘 Lịch sử cập nhật gần đây của bảng điểm này</h3><div class="table-wrap"><table><thead><tr><th>Thời điểm</th><th class="left">Học sinh</th><th class="left">Điểm cũ</th><th class="left">Điểm mới</th><th class="left">Lý do</th></tr></thead><tbody>${logs.map(l => `<tr><td>${esc(l.time)}</td><td class="left">${esc(l.sname || '')}</td><td class="left">${esc(l.old || '')}</td><td class="left">${esc(l.neu || '')}</td><td class="left">${esc(l.reason || '')}</td></tr>`).join('') || '<tr><td colspan="5">Chưa có lần cập nhật nào</td></tr>'}</tbody></table></div></div>` : ''}`);
}
PAGES.gv.nhapdiem = () => scorePage('nhapdiem');
PAGES.gv.capnhat = () => scorePage('capnhat');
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
  if (studentsOf(cid).some(s => (rec(s.id, sb, hk) || {}).status === 'pending')) return toast('Bảng điểm đang Chờ phê duyệt, không thể sửa', 'err');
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
  const upd = state.page === 'capnhat';
  if (changed.some(s => { const r = rec(s.id, sb, hk); const ap = !!r && r.status === 'approved'; return upd ? !ap : ap; }))
    return toast(upd ? 'Mục Cập nhật điểm chỉ dùng cho điểm đã được duyệt; điểm chưa duyệt hãy sửa ở mục Nhập điểm' : 'Điểm đã được duyệt, hãy sửa ở mục Cập nhật điểm', 'err');
  const needReason = changed.some(s => { const r = rec(s.id, sb, hk); return r && r.status === 'approved'; });
  const apply = reason => act('save_scores', { cid, sub: sb, hk, rows, submit: !!submit, reason: reason || '' },
    submit ? 'Đã chốt điểm và gửi Ban giám hiệu duyệt 📨' : upd ? 'Đã lưu cập nhật, chờ Ban giám hiệu duyệt lại 📨' : 'Đã lưu điểm ✔');
  if (needReason) modal('📝 Lý do giải trình chỉnh sửa điểm', `<div class="notice warn">Bạn đang chỉnh sửa điểm đã duyệt. Vui lòng nêu lý do để Ban giám hiệu xem xét.</div><textarea id="rsn" rows="4" style="width:100%" placeholder="Ví dụ: Nhập nhầm điểm kiểm tra giữa kỳ của học sinh..."></textarea>`, 'Xác nhận', () => {
    const t = val('rsn').trim(); if (t.length < 5) { toast('Vui lòng nhập lý do (tối thiểu 5 ký tự)', 'err'); return false; }
    return apply(t);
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
  content(`${title('🕘', 'Lịch sử sửa điểm')}<div class="card"><div class="table-wrap"><table><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Học sinh</th><th>Môn</th><th>HK</th><th class="left">Giá trị cũ</th><th class="left">Giá trị mới</th><th class="left">Lý do / Ghi chú</th></tr></thead><tbody>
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
A.approve = i => { const g = A._pg[i]; act('approve', { cid: g.cid, sub: g.sub, hk: g.hk }, 'Đã duyệt và chốt điểm ✔'); };
A.reject = i => modal('✖ Từ chối bảng điểm', '<textarea id="rj" rows="4" style="width:100%" placeholder="Nêu lý do để giáo viên chỉnh sửa..."></textarea>', 'Từ chối', () => {
  const t = val('rj').trim(); if (!t) { toast('Hãy nhập lý do từ chối', 'err'); return false; }
  const g = A._pg[i];
  return act('reject', { cid: g.cid, sub: g.sub, hk: g.hk, reason: t }, 'Đã từ chối, giáo viên sẽ chỉnh sửa lại');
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
  <select onchange="state.uf={q:state.uf?state.uf.q:'',role:this.value};go('taikhoan')">${opts([['', 'Tất cả vai trò'], ...Object.entries(ROLE_NAME)], f.role)}</select><span class="grow"></span><button class="btn btn-success" onclick="A.addAccount()">➕ Tạo tài khoản</button></div>
  <div class="table-wrap"><table><thead><tr><th class="left">Tên đăng nhập</th><th class="left">Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>
  ${list.map(u => `<tr><td class="left"><b>${esc(u.username)}</b></td><td class="left">${esc(u.name)}</td>
  <td>${u.role === 'hs' || u.role === 'gv' ? ROLE_NAME[u.role] : `<select onchange="A.setRole('${u.username}',this.value)">${opts([['bgh', 'Ban giám hiệu'], ['admin', 'Quản trị viên']], u.role)}</select>`}</td>
  <td>${u.locked ? '<span class="badge b-kem">Đã khóa</span>' : '<span class="badge b-tot">Hoạt động</span>'}</td>
  <td><button class="btn btn-sm btn-warn" onclick="A.resetPw('${u.username}')">🔄 Cấp lại MK</button> <button class="btn btn-sm ${u.locked ? 'btn-success' : 'btn-danger'}" onclick="A.toggleLock('${u.username}')">${u.locked ? '🔓 Mở khóa' : '🔒 Khóa'}</button></td></tr>`).join('')}
  </tbody></table></div><p><small>Hiển thị tối đa 200 tài khoản. Mật khẩu cấp lại mặc định: 123. Thêm/sửa/xóa giáo viên ở mục <a href="#" onclick="go('giaovien');return false">Giáo viên</a>.</small></p></div>`);
};
PAGES.admin.giaovien = () => {
  const q = (state.tq || '').toLowerCase();
  const list = DB.teachers.filter(t => (t.id + ' ' + t.name).toLowerCase().includes(q));
  content(`${title('👩‍🏫', 'Quản lý giáo viên')}<div class="card"><div class="toolbar">
  <input placeholder="🔍 Tìm mã / tên giáo viên" value="${esc(state.tq || '')}" oninput="state.tq=this.value;A.keepFocus('giaovien')"><span class="grow"></span>
  <button class="btn btn-success" onclick="A.addTeacher()">➕ Thêm giáo viên</button></div>
  <div class="table-wrap"><table><thead><tr><th>Mã GV</th><th class="left">Họ và tên</th><th>Tài khoản</th><th>Số lớp–môn phân công</th><th>GVCN lớp</th><th>Thao tác</th></tr></thead><tbody>
  ${list.map(t => { const acc = DB.users.find(u => u.ref === t.id), n = DB.assign.filter(a => a.teacher === t.id).length, cn = DB.classes.filter(c => c.gvcn === t.id).map(c => c.id).join(', ');
    return `<tr><td>${esc(t.id)}</td><td class="left">${esc(t.name)}</td><td>${acc ? esc(acc.username) + (acc.locked ? ' <span class="badge b-kem">Đã khóa</span>' : '') : '—'}</td><td>${n}</td><td>${cn || '—'}</td>
    <td><button class="btn btn-sm btn-info" onclick="A.editTeacher('${t.id}')">✏️ Sửa</button> <button class="btn btn-sm btn-danger" onclick="A.delTeacher('${t.id}')">🗑️ Xóa</button></td></tr>`; }).join('') || '<tr><td colspan="6">Không có giáo viên phù hợp</td></tr>'}
  </tbody></table></div><p><small>Khóa / cấp lại mật khẩu tài khoản giáo viên ở mục <a href="#" onclick="go('taikhoan');return false">Tài khoản & phân quyền</a>.</small></p></div>`);
};
A.keepFocus = p => { go(p); const i = document.querySelector('.toolbar input'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
A.setRole = async (u, r) => {
  if (u.toLowerCase() === S.username.toLowerCase() && r !== 'admin') { toast('Không thể tự hạ quyền chính mình', 'err'); return go('taikhoan'); }
  if (!await act('set_role', { username: u, role: r }, 'Đã cập nhật phân quyền')) go('taikhoan');
};
A.resetPw = u => { if (confirm('Cấp lại mật khẩu về 123 cho ' + u + '?')) act('reset_pw', { username: u }, 'Đã cấp lại mật khẩu: 123'); };
A.toggleLock = u => {
  if (u.toLowerCase() === S.username.toLowerCase()) return toast('Không thể khóa chính mình', 'err');
  act('toggle_lock', { username: u });
};
A.editTeacher = id => {
  const t = tea(id);
  modal('✏️ Sửa giáo viên ' + id, `<div class="form-grid"><label>Họ và tên<input id="tn" value="${esc(t.name)}"></label></div>`, 'Lưu', () => {
    const n = val('tn').trim(); if (!n) { toast('Nhập họ tên', 'err'); return false; }
    return act('edit_teacher', { id, name: n }, 'Đã cập nhật giáo viên');
  });
};
A.delTeacher = id => {
  if (DB.assign.some(a => a.teacher === id)) return toast('Giáo viên đang có phân công, hãy đổi phân công trước', 'err');
  if (DB.classes.some(c => c.gvcn === id)) return toast('Giáo viên đang là GVCN, hãy đổi GVCN trước', 'err');
  if (!confirm('Xóa giáo viên ' + id + '?')) return;
  act('del_teacher', { id }, 'Đã xóa giáo viên');
};
A.addTeacher = () => modal('➕ Thêm giáo viên', `<div class="form-grid"><label>Họ và tên<input id="tn"></label></div><p><small>Tài khoản được tạo tự động, mật khẩu mặc định 123.</small></p>`, 'Thêm', async () => {
  const n = val('tn').trim(); if (!n) { toast('Nhập họ tên', 'err'); return false; }
  const before = new Set(DB.teachers.map(t => t.id));
  const ok = await act('add_teacher', { name: n });
  if (ok) { const t = DB.teachers.find(x => !before.has(x.id)); toast(t ? 'Đã tạo tài khoản ' + t.id + ' (mật khẩu 123)' : 'Đã thêm giáo viên'); }
  return ok;
});

A.addYear = () => modal('➕ Thêm năm học mới', `<div class="form-grid">
  <label>Tên năm học<input id="ny" placeholder="VD: 2027 - 2028"></label>
  <label>Ngày bắt đầu năm<input type="date" id="nys"></label><label>Ngày kết thúc năm<input type="date" id="nye"></label>
  <label>Học kỳ 1 bắt đầu<input type="date" id="n1s"></label><label>Học kỳ 1 kết thúc<input type="date" id="n1e"></label>
  <label>Học kỳ 2 bắt đầu<input type="date" id="n2s"></label><label>Học kỳ 2 kết thúc<input type="date" id="n2e"></label></div>
  <p><small>Năm học mới phải bắt đầu sau năm học hiện hành. Sau khi tạo, năm này trở thành năm học hiện hành.</small></p>`, 'Tạo năm học', () =>
  act('add_year', { name: val('ny'), start: val('nys'), end: val('nye'), hk1s: val('n1s'), hk1e: val('n1e'), hk2s: val('n2s'), hk2e: val('n2e') }, 'Đã tạo năm học mới'));
A.delYear = () => { if (confirm('Xóa năm học hiện hành? Chỉ xóa được khi năm học chưa có phân công hoặc điểm.')) act('del_year', {}, 'Đã xóa năm học'); };

A.addAccount = () => modal('➕ Tạo tài khoản', `<div class="form-grid"><label>Tên đăng nhập<input id="au" placeholder="VD: bgh2"></label>
  <label>Vai trò<select id="ar"><option value="bgh">Ban giám hiệu</option><option value="admin">Quản trị viên</option></select></label></div>
  <p><small>Mật khẩu mặc định 123. Tài khoản giáo viên và học sinh được tạo khi thêm ở mục Giáo viên hoặc Học sinh.</small></p>`, 'Tạo', () => {
  const u = val('au').trim(); if (!u) { toast('Nhập tên đăng nhập', 'err'); return false; }
  return act('add_account', { username: u, role: val('ar') }, 'Đã tạo tài khoản ' + u + ' (mật khẩu 123)');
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
  <label>Lớp<select id="sc">${opts(DB.classes.map(c => [c.id, c.id]), s.classId)}</select></label></div>`, 'Lưu', async () => {
    const n = val('sn').trim(); if (!n || !val('sd')) { toast('Nhập đủ họ tên và ngày sinh', 'err'); return false; }
    const before = new Set(DB.students.map(x => x.id));
    // Sĩ số tối đa (RB9), mã học sinh, tài khoản và nhật ký chuyển lớp do server.py + CSDL xử lý
    const ok = await act('student_save', { id: id || null, name: n, dob: val('sd'), gender: val('sg'), classId: val('sc') }, id ? 'Đã cập nhật học sinh ' + id : '');
    if (ok && !id) { const x = DB.students.find(y => !before.has(y.id)); toast(x ? 'Đã tạo học sinh ' + x.id + ' (mật khẩu 123)' : 'Đã thêm học sinh'); }
    return ok;
  });
};
A.toggleStudent = id => act('toggle_student', { id }, 'Đã cập nhật trạng thái học sinh');
A.delStudent = id => {
  if (!confirm('Xóa học sinh ' + id + '?')) return;
  act('del_student', { id }, 'Đã xóa học sinh ' + id);   // server chặn nếu học sinh đã có điểm
};

PAGES.admin.lop = () => content(`${title('🏫', 'Lớp học & giáo viên chủ nhiệm')}<div class="card"><div class="toolbar"><span class="grow"></span><button class="btn btn-success" onclick="A.addClass()">➕ Thêm lớp</button></div>
  <div class="table-wrap"><table><thead><tr><th>Lớp</th><th>Khối</th><th>Sĩ số</th><th>Giáo viên chủ nhiệm</th><th>Thao tác</th></tr></thead><tbody>
  ${DB.classes.map(c => `<tr><td><b>${c.id}</b></td><td>${c.grade}</td><td>${activeOf(c.id).length}</td><td><select onchange="A.setGvcn('${c.id}',this.value)">${opts([['', '— Chưa có —'], ...DB.teachers.map(t => [t.id, t.name])], c.gvcn)}</select></td>
  <td><button class="btn btn-sm btn-danger" onclick="A.delClass('${c.id}')">🗑️ Xóa</button></td></tr>`).join('')}</tbody></table></div></div>`);
A.setGvcn = async (c, t) => { if (!await act('set_gvcn', { cid: c, gv: t }, 'Đã cập nhật GVCN')) go('lop'); };
A.addClass = () => modal('➕ Thêm lớp', `<div class="form-grid"><label>Khối<select id="cg">${opts([[10, 'Khối 10'], [11, 'Khối 11'], [12, 'Khối 12']], 10)}</select></label><label>Số lớp<input id="cn" type="number" min="1" value="1"></label></div>`, 'Thêm', () => {
  const g = +val('cg'), n = +val('cn'), id = `${g}-${n}`; if (!(n >= 1) || cls(id)) { toast('Lớp đã tồn tại hoặc không hợp lệ', 'err'); return false; }
  return act('add_class', { grade: g, num: n }, 'Đã thêm lớp ' + id);
});
A.delClass = id => {
  if (studentsOf(id).length) return toast('Lớp còn học sinh, không thể xóa', 'err');
  if (DB.assign.some(a => a.classId === id)) return toast('Lớp còn phân công giảng dạy, hãy xóa phân công trước', 'err');
  if (!confirm('Xóa lớp ' + id + '?')) return;
  act('del_class', { id }, 'Đã xóa lớp ' + id);
};

PAGES.admin.mon = () => content(`${title('📚', 'Môn học')}<div class="card"><div class="toolbar"><input id="ms" placeholder="Tên môn học mới"><input id="mh" type="number" min="0.5" step="0.5" value="1" title="Hệ số môn" style="width:120px"><input id="mt" type="number" min="1" value="2" title="Số tiết" style="width:110px"><button class="btn btn-success" onclick="A.addSubject()">➕ Thêm môn</button></div>
  <div class="table-wrap"><table><thead><tr><th>Mã môn</th><th class="left">Tên môn</th><th>Hệ số</th><th>Số tiết</th><th>Thao tác</th></tr></thead><tbody>${DB.subjects.map(s => `<tr><td>${s.id}</td><td class="left">${esc(s.name)}</td><td>${s.heSoMon || 1}</td><td>${s.soTiet || 2}</td><td><button class="btn btn-sm btn-info" onclick="A.editSubject('${s.id}')">✏️ Sửa</button> <button class="btn btn-sm btn-danger" onclick="A.delSubject('${s.id}')">🗑️ Xóa</button></td></tr>`).join('')}</tbody></table></div></div>`);
A.editSubject = id => {
  const s = subj(id);
  modal('✏️ Sửa môn học', `<div class="form-grid"><label>Tên môn<input id="en" value="${esc(s.name)}"></label><label>Hệ số môn<input id="eh" type="number" min="0.5" step="0.5" value="${s.heSoMon || 1}"></label><label>Số tiết<input id="et" type="number" min="1" value="${s.soTiet || 2}"></label></div>`, 'Lưu', () => {
    const n = val('en').trim(), hs = Number(val('eh'));
    if (!n) { toast('Nhập tên môn', 'err'); return false; }
    if (!(hs > 0)) { toast('Hệ số môn phải lớn hơn 0', 'err'); return false; }
    const st = Number(val('et')); if (!(st > 0)) { toast('Số tiết phải lớn hơn 0', 'err'); return false; }
    return act('edit_subject', { id, name: n, heSoMon: hs, soTiet: st }, 'Đã cập nhật môn học');
  });
};
A.addSubject = () => {
  const n = val('ms').trim(); if (!n) return toast('Nhập tên môn', 'err');
  const hs = Number(val('mh')); if (!(hs > 0)) return toast('Hệ số môn phải lớn hơn 0', 'err');
  const st = Number(val('mt')); if (!(st > 0)) return toast('Số tiết phải lớn hơn 0', 'err');
  const id = (n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '') || 'mon' + Date.now()).slice(0, 20);   // maMon NVARCHAR(20)
  if (subj(id)) return toast('Môn học đã tồn tại', 'err');
  act('add_subject', { id, name: n, heSoMon: hs, soTiet: st }, 'Đã thêm môn ' + n);
};
A.delSubject = id => {
  if (!confirm('Xóa môn học này?')) return;
  act('del_subject', { id }, 'Đã xóa môn học');   // server chặn nếu môn đang có phân công hoặc điểm
};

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
A.chgAssign = async (c, s, hk, t) => { if (!await act('chg_assign', { cid: c, sub: s, hk, teacher: t }, 'Đã đổi giáo viên')) go('phancong'); };
A.delAssign = (c, s, hk) => {
  if (!confirm(`Xóa phân công lớp ${c} – ${subj(s).name} – HK${hk}?`)) return;
  act('del_assign', { cid: c, sub: s, hk }, 'Đã xóa phân công');   // server chặn nếu đã có điểm
};
A.addAssign = () => modal('➕ Thêm phân công', `<div class="form-grid"><label>Lớp<select id="pl">${opts(DB.classes.map(c => [c.id, c.id]), '')}</select></label><label>Môn<select id="pm">${opts(DB.subjects.map(s => [s.id, s.name]), '')}</select></label>
  <label>Học kỳ<select id="ph">${opts([[1, 'Học kỳ 1'], [2, 'Học kỳ 2']], state.pchk || 1)}</select></label><label>Giáo viên<select id="pt">${opts(DB.teachers.map(t => [t.id, t.name]), '')}</select></label></div>`, 'Thêm', () => {
  const cid = val('pl'), sb = val('pm'), hk = +val('ph'), t = val('pt');
  if (!cid || !sb || !t) { toast('Chọn đủ lớp, môn và giáo viên', 'err'); return false; }
  if (DB.assign.some(a => a.classId === cid && a.sub === sb && a.hk === hk)) { toast('Lớp–môn này đã được phân công trong học kỳ đã chọn', 'err'); return false; }
  return act('add_assign', { cid, sub: sb, hk, teacher: t }, 'Đã thêm phân công');
});

PAGES.admin.kyhoc = () => content(`${title('🗓️', 'Năm học & học kỳ')}
  <div class="card"><h3>Năm học hiện hành</h3><div class="toolbar"><input id="yr" value="${esc(DB.settings.year)}"><button class="btn btn-success" onclick="A.saveYear()">💾 Lưu</button> <button class="btn btn-success" onclick="A.addYear()">➕ Thêm năm học</button> <button class="btn btn-danger" onclick="A.delYear()">🗑️ Xóa năm học hiện hành</button></div></div>
  ${[1, 2].map(hk => `<div class="card"><h3>Học kỳ ${hk}</h3>
  <div class="form-grid"><label>Ngày bắt đầu<input type="date" id="hs${hk}" value="${hkSet(hk).start}"></label><label>Ngày kết thúc<input type="date" id="he${hk}" value="${hkSet(hk).end}"></label></div><br>
  <button class="btn btn-success" onclick="A.saveWindow(${hk})">💾 Lưu học kỳ ${hk}</button></div>`).join('')}`);
A.saveYear = async () => {
  const y = val('yr').trim(); if (!y) return toast('Nhập năm học', 'err');
  if (await act('save_year', { year: y }, 'Đã lưu năm học')) $('#yearChip').textContent = 'Năm học ' + DB.settings.year;
};
A.saveWindow = hk => {
  const s = val('hs' + hk), e = val('he' + hk);
  if (!s || !e || s >= e) return toast('Ngày kết thúc phải sau ngày bắt đầu', 'err');   // RB2
  const o = hkSet(hk === 1 ? 2 : 1);
  if (s <= o.end && o.start <= e) return toast('Thời gian học kỳ không được chồng lấn với học kỳ còn lại', 'err');   // RB4
  act('save_window', { hk, start: s, end: e }, 'Đã lưu học kỳ');
};

/* ----------------------------- KHỞI ĐỘNG ----------------------------- */
// Còn phiên đăng nhập trong tab này thì tải lại dữ liệu; phiên hết hạn (server khởi động lại) thì về màn đăng nhập
if (TOKEN) loadDB().then(enterApp).catch(e => { endSession(); toast(e.message, 'err'); });

/* ----------------------------- ĐỔI MẬT KHẨU ----------------------------- */
A.changePw = () => modal('🔑 Đổi mật khẩu',
  `<div class="form-grid"><label>Mật khẩu hiện tại<input id="pwOld" type="password" autocomplete="current-password"></label>
   <label>Mật khẩu mới (tối thiểu 6 ký tự)<input id="pwNew" type="password" autocomplete="new-password"></label>
   <label>Nhập lại mật khẩu mới<input id="pwNew2" type="password" autocomplete="new-password"></label></div>`,
  'Đổi mật khẩu', () => {
    const o = val('pwOld') || '', n = val('pwNew') || '';
    if (n.length < 6) { toast('Mật khẩu mới tối thiểu 6 ký tự', 'err'); return false; }
    if (n !== (val('pwNew2') || '')) { toast('Hai mật khẩu mới không khớp', 'err'); return false; }
    return act('change_pw', { old: o, new: n }, 'Đã đổi mật khẩu');
  });