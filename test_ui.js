// Chạy thử giao diện bằng DOM giả: node test_ui.js
const fs = require('fs'), vm = require('vm');
const els = {}, toasts = [];
const mk = () => ({ innerHTML: '', value: '', hidden: false, dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} },
  appendChild() {}, remove() {}, set textContent(v) { toasts.push(v); }, setSelectionRange() {}, focus() {} });
const get = s => els[s] || (els[s] = mk());
const store = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => m[k] = String(v), removeItem: k => delete m[k] }; };
const ctx = { document: { querySelector: get, querySelectorAll: () => [], createElement: mk, body: { classList: { add() {}, remove() {}, toggle() {} } } },
  localStorage: store(), sessionStorage: store(), window: { scrollTo() {}, print() {} }, console, setTimeout: () => 0, confirm: () => true, URL: {}, Blob: class {} };
ctx.globalThis = ctx; vm.createContext(ctx);
const js = fs.readFileSync('index.js', 'utf8') + `
;globalThis.T = { run(role, user, hk) { S = DB.users.find(u => u.username === user); const out = [];
    for (const m of MENU[role]) { state.hk = hk; try { go(m[0]); out.push([m[0], true]); } catch (e) { out.push([m[0], false, e.message]); } } return out; },
  DB: () => DB, A, state, go, stu, subj, S: u => { S = DB.users.find(x => x.username === u); } }`;
vm.runInContext(js, ctx);
const T = ctx.T; let bad = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  ' + extra)); if (!ok) bad++; };
for (const [role, user] of [['hs', 'C101'], ['ph', 'PHC101'], ['gv', 'gv01'], ['bgh', 'bgh'], ['admin', 'admin']])
  for (const hk of [1, 2, 3]) {
    const r = T.run(role, user, hk), f = r.filter(x => !x[1]);
    check(`${role} HK${hk}: ${r.length} trang hiển thị không lỗi`, f.length === 0, JSON.stringify(f));
  }
const val = (id, v) => get('#' + id).value = v, click = () => get('#mdOk').onclick();
// chuyển lớp
T.S('admin'); T.A.studentForm('C101');
val('sn', 'Nguyễn Test'); val('sd', '2011-01-01'); val('sg', 'Nam'); val('sc', '10-2'); click();
const s1 = T.stu('C101');
check('Chuyển lớp C101: 10-1 -> 10-2, STT mới = 11', s1.classId === '10-2' && s1.stt === 11, JSON.stringify(s1));
check('Chuyển lớp được ghi nhật ký', T.DB().logs.some(l => /Chuyển lớp 10-1 → 10-2/.test(l.note || '')));
// số tiết môn học
val('ms', 'Âm nhạc'); val('mh', '1'); val('mt', '3'); T.A.addSubject();
check('Thêm môn học có số tiết', (T.subj('amnhac') || {}).soTiet === 3);
val('mt', '0'); val('ms', 'Mỹ thuật'); T.A.addSubject();
check('Số tiết = 0 bị chặn', !T.subj('mythuat'));
// ngày học kỳ (RB2, RB4)
val('hs1', '2026-09-05'); val('he1', '2027-02-01'); T.A.saveWindow(1);
check('HK1 chồng lấn HK2 bị chặn (RB4)', /chồng lấn/.test(toasts[toasts.length - 1] || ''));
val('he1', '2026-09-01'); T.A.saveWindow(1);
check('HK1 kết thúc trước bắt đầu bị chặn (RB2)', /sau ngày bắt đầu/.test(toasts[toasts.length - 1] || ''));
// vai trò tài khoản giáo viên không đổi được (RB5)
const html = els['#content'].innerHTML; T.go('taikhoan');
const h2 = els['#content'].innerHTML;
check('Tài khoản giáo viên không còn ô đổi vai trò', !/setRole\('gv01'/.test(h2));
console.log(bad ? `\n${bad} lỗi` : '\nTất cả đạt'); process.exit(bad ? 1 : 0);
