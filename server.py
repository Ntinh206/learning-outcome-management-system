"""
Backend cho Hệ thống quản lý kết quả học tập – THPT Hàn Thuyên
FastAPI + pyodbc  ->  SQL Server (database.sql)

Chạy:   uvicorn server:app --reload          rồi mở http://localhost:8000
Chuỗi kết nối lấy từ biến môi trường QLKQ_CONN (xem README.md).
"""
import copy
import datetime as dt
import hashlib
import hmac
import os
import re
import secrets
import time

import pyodbc
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse

BASE = os.path.dirname(os.path.abspath(__file__))
CONN_STR = os.environ.get("QLKQ_CONN") or (
    "DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost;DATABASE=QLKQ_HanThuyen;"
    "Trusted_Connection=yes;TrustServerCertificate=yes"
)
MAX_SI_SO = 45
DEFAULT_PW = "123"
# Các cột điểm (phải khớp với COLS trong index.js và trọng số trong v_DTB của database.sql).
# n = số ô điểm trong cột; w = hệ số của mỗi ô.
#   ĐTB môn = Σ(điểm × hệ số) / Σ(hệ số)  trên mọi ô của môn (cần đủ mọi ô mới tính)
#   ĐTB học kỳ = Σ(ĐTB môn × hệ số môn) / Σ(hệ số môn)   (làm tròn 0.1)
#   Cả năm = (HK1×wHk1 + HK2×wHk2) / (wHk1 + wHk2)
# Muốn đổi trọng số hoặc số cột: sửa ở đây, giao diện tự đọc lại. Hệ số được lưu theo từng điểm (Diem.heSo)
# nên đổi w chỉ áp dụng cho điểm nhập sau đó; các điểm cũ giữ hệ số cũ.
RULES = {"cols": [
    {"key": "tx", "loai": "Miệng", "h": "Miệng", "n": 3, "w": 1},
    {"key": "p15", "loai": "15 phút", "h": "15 phút", "n": 2, "w": 1},
    {"key": "t1", "loai": "1 tiết", "h": "1 tiết", "n": 1, "w": 2},
    {"key": "gk", "loai": "Giữa kỳ", "h": "GK", "n": 1, "w": 2},
    {"key": "ck", "loai": "Cuối kỳ", "h": "CK", "n": 1, "w": 3},
], "gioi": 8, "kha": 6.5, "tb": 5, "yeu": 3.5, "wHk1": 1, "wHk2": 2}
COL_BY_LOAI = {c["loai"]: c for c in RULES["cols"]}
SESSION_TTL = 8 * 3600          # phiên không dùng quá 8 giờ thì hết hạn
LOGIN_MAX_FAIL = 5              # sai mật khẩu quá 5 lần ...
LOGIN_WINDOW = 15 * 60          # ... trong 15 phút thì tạm khóa đăng nhập tài khoản đó

ROLE_DB2JS = {"Quản trị": "admin", "Ban giám hiệu": "bgh", "Giáo viên": "gv", "Học sinh": "hs"}
ROLE_JS2DB = {v: k for k, v in ROLE_DB2JS.items()}
ST_DB2JS = {"Nháp": "draft", "Đã gửi": "pending", "Đã duyệt": "approved", "Từ chối": "rejected"}
DEFAULT_NAMES = {"admin": "Quản trị hệ thống", "bgh": "Thầy Hiệu trưởng"}
GRADE_LETTER = {10: "C", 11: "B", 12: "A"}

app = FastAPI(title="QLKQ Hàn Thuyên")
SESSIONS: dict[str, dict] = {}
FAILS: dict[str, list] = {}   # tên đăng nhập (chữ thường) -> [số lần sai, thời điểm sai đầu tiên]


# ----------------------------------------------------------------- tiện ích
class ApiError(Exception):
    def __init__(self, status, msg):
        self.status, self.msg = status, msg


def connect():
    return pyodbc.connect(CONN_STR, autocommit=False)


def sql_msg(e: pyodbc.Error) -> str:
    """Lấy thông điệp tiếng Việt từ THROW/RAISERROR của trigger."""
    s = str(e.args[1]) if len(e.args) > 1 else str(e)
    m = re.search(r"\[SQL Server\](.*?)(?: \(\d+\))*(?: \(SQL\w+\))?$", s, re.S)
    msg = (m.group(1) if m else s).strip()
    low = msg.lower()
    if "reference constraint" in low:
        return "Dữ liệu đang được sử dụng ở nơi khác, không thể xóa hoặc sửa"
    if "unique" in low or "duplicate key" in low:
        return "Dữ liệu bị trùng với bản ghi đã có"
    if "check constraint" in low:
        return "Dữ liệu không hợp lệ (vi phạm ràng buộc của cơ sở dữ liệu)"
    return msg


def hash_pw(pw: str) -> str:
    salt = secrets.token_hex(8)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 100_000).hex()
    return f"pbkdf2${salt}${h}"


def check_pw(pw: str, stored: str) -> bool:
    if stored.startswith("pbkdf2$"):
        _, salt, h = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 100_000).hex()
        return hmac.compare_digest(calc.encode(), h.encode())
    return hmac.compare_digest(pw.encode(), stored.encode())  # tài khoản mẫu trong database.sql lưu mật khẩu thô


def rows(cur, sql, *a):
    cur.execute(sql, *a)
    return cur.fetchall()


def one(cur, sql, *a):
    cur.execute(sql, *a)
    return cur.fetchone()


def new_identity(cur, sql, *a) -> int:
    cur.execute("SET NOCOUNT ON; " + sql + "; SELECT CAST(SCOPE_IDENTITY() AS INT);", *a)
    return cur.fetchone()[0]


def cur_hk(cur, n) -> str:
    """Mã học kỳ n của năm học hiện hành (năm có ngày bắt đầu muộn nhất)."""
    r = one(cur, "SELECT maHK FROM HocKy WHERE maNamHoc=(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC) "
                 "AND RIGHT(maHK,1)=?", str(int(n)))
    if not r:
        raise ApiError(400, "Chưa có học kỳ cho năm học hiện hành")
    return r[0]


def iso(d):
    return d.isoformat() if d else ""



def auth(x_token: str = Header(default="")) -> dict:
    s = SESSIONS.get(x_token)
    if not s or s["exp"] < time.time():
        SESSIONS.pop(x_token, None)
        raise HTTPException(401, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại")
    s["exp"] = time.time() + SESSION_TTL   # mỗi thao tác gia hạn phiên
    return s


def empty_draft() -> dict:
    return {c["key"]: [None] * c["n"] for c in RULES["cols"]}


def record_fail(key: str):
    now = time.time()
    f = FAILS.get(key)
    if not f or now - f[1] >= LOGIN_WINDOW:
        FAILS[key] = [1, now]
    else:
        f[0] += 1


def ensure_active(cur, sess, token):
    r = one(cur, "SELECT trangThai FROM TaiKhoan WHERE maTK=?", sess["maTK"])
    if not r or r[0] != "Hoạt động":
        SESSIONS.pop(token, None)
        raise HTTPException(401, "Tài khoản đã bị khóa hoặc không còn tồn tại")


# ----------------------------------------------------------------- đăng nhập
@app.post("/api/login")
def login(body: dict):
    user, pw = str(body.get("username", "")).strip(), str(body.get("password", ""))
    key, now = user.lower(), time.time()
    for t in [t for t, v in SESSIONS.items() if v["exp"] < now]:
        SESSIONS.pop(t, None)
    f = FAILS.get(key)
    if f and now - f[1] < LOGIN_WINDOW and f[0] >= LOGIN_MAX_FAIL:
        raise HTTPException(429, "Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút")
    conn = connect()
    try:
        cur = conn.cursor()
        r = one(cur, "SELECT maTK, matKhau, vaiTro, trangThai FROM TaiKhoan WHERE tenDangNhap=?", user)
        if not r or not check_pw(pw, r.matKhau):
            record_fail(key)
            raise HTTPException(401, "Thông tin đăng nhập không đúng")
        if r.trangThai != "Hoạt động":
            raise HTTPException(401, "Tài khoản đã bị khóa")
        if not r.matKhau.startswith("pbkdf2$"):  # nâng cấp mật khẩu thô lên băm
            cur.execute("UPDATE TaiKhoan SET matKhau=? WHERE maTK=?", hash_pw(pw), r.maTK)
            conn.commit()
        ref = one(
            cur,
            "SELECT COALESCE((SELECT maGV FROM GiaoVien WHERE maTK=?),"
            "(SELECT maHS FROM HocSinh WHERE maTK=?))",
            r.maTK, r.maTK)[0]
        role = ROLE_DB2JS[r.vaiTro]
        token = secrets.token_urlsafe(32)
        FAILS.pop(key, None)
        SESSIONS[token] = {"maTK": r.maTK, "role": role, "ref": ref or user.lower(), "username": user,
                           "exp": now + SESSION_TTL}
        return {"token": token}
    except pyodbc.Error as e:
        raise HTTPException(500, "Lỗi cơ sở dữ liệu: " + sql_msg(e))
    finally:
        conn.close()


@app.post("/api/logout")
def logout(x_token: str = Header(default="")):
    SESSIONS.pop(x_token, None)
    return {"ok": True}


# ----------------------------------------------------------------- đọc dữ liệu
def build_data(cur, sess) -> dict:
    role, me_ref = sess["role"], sess["ref"]

    nh = one(cur, "SELECT TOP 1 tenNamHoc FROM NamHoc ORDER BY ngayBatDau DESC")
    hk = {1: {"start": "", "end": ""}, 2: {"start": "", "end": ""}}
    for maHK, bd, kt in rows(cur, "SELECT maHK, ngayBatDau, ngayKetThuc FROM HocKy WHERE maNamHoc=(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC)"):
        hk[int(maHK[-1])] = {"start": iso(bd), "end": iso(kt)}
    settings = {"year": nh[0] if nh else "", "hk": hk, "rules": RULES}

    subjects = [{"id": r[0], "name": r[1], "soTiet": r[2], "heSoMon": float(r[3])}
                for r in rows(cur, "SELECT maMon, tenMon, soTiet, heSoMon FROM MonHoc ORDER BY maMon")]
    teachers = [{"id": r[0], "name": r[1]} for r in rows(cur, "SELECT maGV, hoTen FROM GiaoVien ORDER BY maGV")]
    classes = []
    for maLop, khoi, gv in rows(cur, "SELECT maLop, khoi, maGVCN FROM LopHoc ORDER BY khoi, maLop"):
        try:
            num = int(maLop.split("-")[1])
        except (IndexError, ValueError):
            num = 1
        classes.append({"id": maLop, "grade": khoi, "num": num, "gvcn": gv or ""})
    assign = [{"classId": r[0], "sub": r[1], "hk": int(r[2][-1]), "teacher": r[3]}
              for r in rows(cur, "SELECT maLop, maMon, maHK, maGV FROM PhanCong WHERE maHK IN (SELECT h.maHK FROM HocKy h WHERE h.maNamHoc=(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC))")]

    students = []
    for r in rows(cur, "SELECT maHS, stt, maLop, gioiTinh, hoTen, ngaySinh, trangThai "
                       "FROM HocSinh ORDER BY maLop, stt"):
        students.append({"id": r[0], "stt": r[1] or 0, "classId": r[2], "gender": r[3] or "", "name": r[4],
                         "dob": iso(r[5]), "trangThai": r[6]})

    # tài khoản
    users = []
    for r in rows(cur, """
            SELECT t.maTK, t.tenDangNhap, t.vaiTro, t.trangThai,
                   COALESCE(g.hoTen,h.hoTen), COALESCE(g.maGV,h.maHS)
            FROM TaiKhoan t
            LEFT JOIN GiaoVien g ON g.maTK=t.maTK
            LEFT JOIN HocSinh h ON h.maTK=t.maTK
            ORDER BY t.maTK"""):
        users.append({"maTK": r[0], "username": r[1], "role": ROLE_DB2JS[r[2]], "locked": r[3] != "Hoạt động",
                      "name": r[4] or DEFAULT_NAMES.get(r[1], r[1]), "ref": r[5] or r[1]})
    me = next(u for u in users if u["maTK"] == sess["maTK"])

    # điểm: dựng lại dạng {draft, pub, status} từ BangDiem + Diem
    sheets = {}
    for maBD, lop, mon, maHK, tt, lydo in rows(cur, """
            SELECT b.maBD, p.maLop, p.maMon, p.maHK, b.trangThai, b.lyDoTuChoi
            FROM PhanCong p JOIN BangDiem b ON b.maBD=p.maBD WHERE p.maHK IN (SELECT h.maHK FROM HocKy h WHERE h.maNamHoc=(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC))"""):
        sheets[maBD] = {"lop": lop, "mon": mon, "hk": int(maHK[-1]), "st": ST_DB2JS[tt], "rj": lydo or ""}
    active = {}
    for s in students:
        if s["trangThai"] == "Đang học":
            active.setdefault(s["classId"], []).append(s["id"])

    def new_rec(sh):
        return {"draft": empty_draft(), "pub": None, "status": sh["st"],
                "reason": "", "rejectReason": sh["rj"]}

    scores = {}
    for sh in sheets.values():
        for sid in active.get(sh["lop"], []):
            scores[f"{sid}|{sh['mon']}|{sh['hk']}"] = new_rec(sh)
    for maBD, sid, loai, val, tt in rows(cur, "SELECT maBD, maHS, loaiDiem, giaTri, thuTu FROM Diem ORDER BY maDiem"):
        sh = sheets.get(maBD)
        if not sh:
            continue
        r = scores.setdefault(f"{sid}|{sh['mon']}|{sh['hk']}", new_rec(sh))
        c = COL_BY_LOAI.get(loai)
        if c and tt and 1 <= tt <= c["n"]:
            r["draft"][c["key"]][tt - 1] = float(val)
    for r in scores.values():
        if r["status"] == "approved":
            r["pub"] = copy.deepcopy(r["draft"])
    for maBD, sid, lydo in rows(cur, """
            SELECT d.maBD, d.maHS, ls.lyDo
            FROM LichSuSuaDiem ls JOIN Diem d ON d.maDiem=ls.maDiem
            ORDER BY ls.thoiGianSua, ls.maLS"""):
        sh = sheets.get(maBD)
        r = scores.get(f"{sid}|{sh['mon']}|{sh['hk']}") if sh else None
        if r and r["status"] == "pending":
            r["reason"] = lydo

    # nhật ký
    logs = []
    if role != "hs":
        def who(g_id, g_name, uname):
            return g_id or uname, g_name or DEFAULT_NAMES.get(uname, uname)
        for t, gid, gname, uname, sid, sname, lop, mon, maHK, loai, cu, moi, lydo in rows(cur, """
            SELECT ls.thoiGianSua, g.maGV, g.hoTen, t.tenDangNhap, d.maHS, h.hoTen,
                   p.maLop, p.maMon, p.maHK, d.loaiDiem, ls.diemCu, ls.diemMoi, ls.lyDo
            FROM LichSuSuaDiem ls
            JOIN Diem d ON d.maDiem=ls.maDiem
            JOIN HocSinh h ON h.maHS=d.maHS
            JOIN PhanCong p ON p.maBD=d.maBD
            JOIN TaiKhoan t ON t.maTK=ls.maTKSua
            LEFT JOIN GiaoVien g ON g.maTK=t.maTK WHERE p.maHK IN (SELECT h.maHK FROM HocKy h WHERE h.maNamHoc=(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC))"""):
            by, byName = who(gid, gname, uname)
            logs.append({
                "_t": t, "time": t.strftime("%d/%m/%Y %H:%M:%S"), "by": by, "byName": byName,
                "sid": sid, "sname": sname, "cid": lop, "sub": mon, "hk": int(maHK[-1]),
                "old": f"{loai}: {float(cu):g}", "neu": f"{loai}: {float(moi):g}", "reason": lydo,
            })
        logs.sort(key=lambda x: x["_t"], reverse=True)
        if role == "gv":
            logs = [x for x in logs if x["by"] == me_ref]
        logs = logs[:500]
        for x in logs:
            x.pop("_t")

    # học sinh chỉ thấy dữ liệu của mình (và trạng thái duyệt của bạn cùng lớp để tính RB10, không kèm điểm)
    if role == "hs":
        mine = next((s for s in students if s["id"] == me_ref), None)
        cid = mine["classId"] if mine else None
        def masked(s):  # bạn cùng lớp: chỉ giữ thông tin tối thiểu
            return {"id": s["id"], "stt": s["stt"], "classId": s["classId"], "gender": "", "name": "",
                    "dob": "", "trangThai": s["trangThai"]}

        students = [s if s["id"] == me_ref else masked(s) for s in students if s["classId"] == cid]
        for key, r in scores.items():
            r["draft"] = empty_draft()  # học sinh không nhận điểm nháp
            r["reason"], r["rejectReason"] = "", ""
            if key.split("|")[0] != me_ref:
                r["pub"] = None
        scores = {k: v for k, v in scores.items() if k.split("|")[0] in {s["id"] for s in students}}
    if role != "admin":
        users = [me]
    return {"settings": settings, "subjects": subjects, "teachers": teachers, "classes": classes, "assign": assign,
            "students": students, "users": users, "scores": scores, "logs": logs, "me": me}


@app.get("/api/data")
def get_data(sess: dict = Depends(auth), x_token: str = Header(default="")):
    conn = connect()
    try:
        cur = conn.cursor()
        ensure_active(cur, sess, x_token)
        return build_data(cur, sess)
    except pyodbc.Error as e:
        raise HTTPException(500, "Lỗi cơ sở dữ liệu: " + sql_msg(e))
    finally:
        conn.close()


# ----------------------------------------------------------------- thao tác ghi
ACTIONS: dict = {}


def action(name, *roles):
    def deco(fn):
        ACTIONS[name] = (fn, roles)
        return fn
    return deco


@app.post("/api/act/{name}")
def do_action(name: str, body: dict, sess: dict = Depends(auth), x_token: str = Header(default="")):
    if name not in ACTIONS:
        raise HTTPException(404, "Thao tác không tồn tại")
    fn, roles = ACTIONS[name]
    if sess["role"] not in roles:
        raise HTTPException(403, "Bạn không có quyền thực hiện thao tác này")
    conn = connect()
    try:
        cur = conn.cursor()
        ensure_active(cur, sess, x_token)
        fn(cur, sess, body)
        conn.commit()
        return {"ok": True}
    except ApiError as e:
        conn.rollback()
        raise HTTPException(e.status, e.msg)
    except pyodbc.Error as e:
        try:
            conn.rollback()
        except pyodbc.Error:
            pass
        raise HTTPException(400, sql_msg(e))
    finally:
        conn.close()


def active_hs(cur, cid) -> list:
    return [x[0] for x in rows(cur, "SELECT maHS FROM HocSinh WHERE maLop=? AND trangThai=N'Đang học'", cid)]


def sheet_complete_set(cur, maBD) -> set:
    """Các học sinh đã có đủ mọi ô điểm trong bảng điểm (theo RULES["cols"]).
    Cùng quy tắc với calcAvgRaw trong index.js."""
    got = {}
    for maHS, loai, tt in rows(cur, "SELECT maHS, loaiDiem, thuTu FROM Diem WHERE maBD=?", maBD):
        got.setdefault(maHS, set()).add((loai, tt))
    need = {(c["loai"], k + 1) for c in RULES["cols"] for k in range(c["n"])}
    return {sid for sid, cells in got.items() if need <= cells}


def sync_kq(cur, cid, hk: int):
    """RB10: KetQuaHocTap chỉ có khi mọi bảng điểm của lớp trong học kỳ đã duyệt.
    - Khi lớp còn bảng điểm chưa duyệt: xóa kết quả của học sinh đang học có điểm trong lớp này.
      Học sinh đã chuyển đi hoặc nghỉ học giữ nguyên kết quả đã có, vì điểm của họ không đổi.
    - Khi mọi bảng điểm đã duyệt: ghi kết quả cho học sinh đang học đủ điểm mà chưa có kết quả.
      ĐTB và xếp loại lấy từ view v_KetQuaHK, không nhập tay."""
    maHK = cur_hk(cur, hk)
    sheets = rows(cur, "SELECT p.maBD, b.trangThai FROM PhanCong p LEFT JOIN BangDiem b ON b.maBD=p.maBD "
                       "WHERE p.maLop=? AND p.maHK=?", cid, maHK)
    if not sheets or any(bd is None or st != "Đã duyệt" for bd, st in sheets):
        cur.execute("""DELETE FROM KetQuaHocTap WHERE maHK=? AND maHS IN (
                         SELECT d.maHS FROM Diem d
                         JOIN PhanCong p ON p.maBD=d.maBD
                         JOIN HocSinh h ON h.maHS=d.maHS
                         WHERE p.maLop=? AND p.maHK=? AND h.trangThai=N'Đang học')""", maHK, cid, maHK)
        return
    ok = None
    for bd, _ in sheets:
        done = sheet_complete_set(cur, bd)
        ok = done if ok is None else ok & done
    ok = ok or set()
    for sid in active_hs(cur, cid):
        if sid in ok and not one(cur, "SELECT 1 FROM KetQuaHocTap WHERE maHS=? AND maHK=?", sid, maHK):
            cur.execute("""INSERT INTO KetQuaHocTap(diemTrungBinh, xepLoai, maHS, maHK)
                           SELECT v.diemTrungBinh, v.xepLoai, v.maHS, v.maHK
                           FROM v_KetQuaHK v WHERE v.maHS=? AND v.maHK=?""", sid, maHK)


# ---- Giáo viên: nhập / gửi điểm ------------------------------------------------
@action("save_scores", "gv")
def a_save_scores(cur, s, b):
    cid, sub, hk = b["cid"], b["sub"], cur_hk(cur, b["hk"])
    r = one(cur, "SELECT maPC, maBD FROM PhanCong WHERE maGV=? AND maLop=? AND maMon=? AND maHK=?",
            s["ref"], cid, sub, hk)
    if not r:
        raise ApiError(403, "Bạn không được phân công môn này cho lớp này trong học kỳ đã chọn")
    maPC, maBD = r
    if maBD is None:
        maBD = new_identity(cur, "INSERT INTO BangDiem DEFAULT VALUES")
        cur.execute("UPDATE PhanCong SET maBD=? WHERE maPC=?", maBD, maPC)
    status_now = one(cur, "SELECT trangThai FROM BangDiem WHERE maBD=?", maBD)[0]
    if status_now == "Đã gửi":
        raise ApiError(400, "Bảng điểm đang Đã gửi, chờ Ban giám hiệu duyệt – không thể sửa")

    # trigger RB7/RB8 đọc người thao tác và lý do từ ngữ cảnh phiên (SESSION_CONTEXT)
    reason = (b.get("reason") or "").strip()
    cur.execute("EXEC sp_set_session_context @key=N'maTK', @value=?", s["maTK"])
    cur.execute("EXEC sp_set_session_context @key=N'lyDo', @value=?", reason or "Nhập điểm")
    # RB7: trigger tg_diem_upd chỉ cho sửa bảng đã duyệt khi cờ này bằng 1 (đã có lý do ở trên)
    cur.execute("EXEC sp_set_session_context @key=N'suaDaDuyet', @value=?", 1 if status_now == "Đã duyệt" else 0)

    active = set(active_hs(cur, cid))
    exist = {}   # maHS -> {(loaiDiem, thuTu): (maDiem, giaTri)}
    for maDiem, maHS, loai, val, tt in rows(cur, "SELECT maDiem, maHS, loaiDiem, giaTri, thuTu FROM Diem "
                                                  "WHERE maBD=? ORDER BY maDiem", maBD):
        exist.setdefault(maHS, {})[(loai, tt)] = (maDiem, float(val))

    ins, upd, dele = [], [], []
    for sid, row in (b.get("rows") or {}).items():
        if sid not in active:
            continue
        e = exist.get(sid, {})
        for c in RULES["cols"]:
            vals = row.get(c["key"]) or []
            if not isinstance(vals, list):
                raise ApiError(400, "Dữ liệu điểm không đúng định dạng")
            vals = list(vals) + [None] * (c["n"] - len(vals))
            for k in range(c["n"]):
                tt, v = k + 1, vals[k]
                if v in (None, ""):
                    v = None
                else:
                    try:
                        v = round(float(v), 2)
                    except (TypeError, ValueError):
                        raise ApiError(400, "Điểm phải là số trong khoảng 0–10")
                    if not 0 <= v <= 10:
                        raise ApiError(400, "Điểm phải nằm trong khoảng 0–10")
                old = e.get((c["loai"], tt))
                if old is None:
                    if v is not None:
                        ins.append((c["loai"], v, c["w"], maBD, sid, tt))
                elif v is None:
                    dele.append(old[0])
                elif abs(old[1] - v) > 1e-9:
                    upd.append((old[0], v))

    changed = bool(ins or upd or dele)
    if changed and status_now == "Đã duyệt":
        if len(reason) < 5:
            raise ApiError(400, "Sửa điểm đã duyệt cần lý do giải trình (tối thiểu 5 ký tự)")
        if dele:
            raise ApiError(400, "Không xóa điểm đã duyệt; hãy nhập lại giá trị mới")
        if ins:
            raise ApiError(400, "Bảng điểm đã duyệt không thể thêm điểm mới; hãy báo Ban giám hiệu")
    for d in dele:
        cur.execute("DELETE FROM Diem WHERE maDiem=?", d)
    for t in ins:
        cur.execute("INSERT INTO Diem(loaiDiem, giaTri, heSo, maBD, maHS, thuTu) VALUES (?,?,?,?,?,?)", *t)
    if upd:  # sửa trong MỘT câu lệnh để trigger RB8 chỉ chuyển bảng điểm đã duyệt về 'Đã gửi' một lần
        vals = ",".join(["(?,?)"] * len(upd))
        cur.execute("UPDATE d SET d.giaTri = v.gt FROM Diem d JOIN (VALUES " + vals + ") v(id, gt) ON d.maDiem = v.id",
                    *[x for u in upd for x in u])

    # Chốt gửi (từ Nháp/Từ chối) hoặc sửa điểm đã duyệt (trigger đưa về Đã gửi): mọi học sinh đang học phải đủ điểm
    sending = (bool(b.get("submit")) and status_now in ("Nháp", "Từ chối")) or (changed and status_now == "Đã duyệt")
    if sending:
        done = sheet_complete_set(cur, maBD)
        missing = sorted(sid for sid in active if sid not in done)
        if missing:
            names = ", ".join(str(x) for x in missing[:3]) + (" …" if len(missing) > 3 else "")
            raise ApiError(400, f"Chưa nhập đầy đủ điểm cho {len(missing)} học sinh (mã: {names}). "
                                f"Cần đủ mọi cột điểm. Hãy chọn Lưu điểm để lưu tạm.")
    if b.get("submit"):
        cur.execute("""UPDATE BangDiem SET trangThai=N'Đã gửi', ngayGui=CAST(GETDATE() AS DATE), ngayPheDuyet=NULL,
                       maTKPheDuyet=NULL, lyDoTuChoi=NULL WHERE maBD=? AND trangThai IN (N'Nháp', N'Từ chối')""", maBD)

    sync_kq(cur, cid, int(b["hk"]))


# ---- Ban giám hiệu: duyệt / từ chối ---------------------------------------------
def sheet_of(cur, b):
    r = one(cur, "SELECT maBD FROM PhanCong WHERE maLop=? AND maMon=? AND maHK=?", b["cid"], b["sub"], cur_hk(cur, b["hk"]))
    if not r or r[0] is None:
        raise ApiError(404, "Không tìm thấy bảng điểm")
    return r[0]


@action("approve", "bgh")
def a_approve(cur, s, b):
    maBD = sheet_of(cur, b)
    done = sheet_complete_set(cur, maBD)
    missing = [x for x in active_hs(cur, b["cid"]) if x not in done]
    if missing:
        raise ApiError(400, f"Chưa thể duyệt: còn {len(missing)} học sinh chưa đủ điểm")
    cur.execute("""UPDATE BangDiem SET trangThai=N'Đã duyệt', ngayPheDuyet=CAST(GETDATE() AS DATE),
                   maTKPheDuyet=?, lyDoTuChoi=NULL
                   WHERE maBD=? AND trangThai=N'Đã gửi'""", s["maTK"], maBD)
    if cur.rowcount == 0:
        raise ApiError(400, "Bảng điểm không ở trạng thái chờ duyệt")
    sync_kq(cur, b["cid"], int(b["hk"]))


@action("reject", "bgh")
def a_reject(cur, s, b):
    reason = (b.get("reason") or "").strip()
    if not reason:
        raise ApiError(400, "Hãy nhập lý do từ chối")
    maBD = sheet_of(cur, b)
    cur.execute("""UPDATE BangDiem SET trangThai=N'Từ chối', ngayPheDuyet=CAST(GETDATE() AS DATE),
                   maTKPheDuyet=?, lyDoTuChoi=?
                   WHERE maBD=? AND trangThai=N'Đã gửi'""", s["maTK"], reason, maBD)
    if cur.rowcount == 0:
        raise ApiError(400, "Bảng điểm không ở trạng thái chờ duyệt")
    sync_kq(cur, b["cid"], int(b["hk"]))


# ---- Quản trị: tài khoản & giáo viên --------------------------------------------
@action("set_role", "admin")
def a_set_role(cur, s, b):
    u, role = b["username"], b["role"]
    if role not in ("bgh", "admin"):
        raise ApiError(400, "Chỉ được chuyển giữa Ban giám hiệu và Quản trị viên")
    if u.lower() == s["username"].lower() and role != "admin":
        raise ApiError(400, "Không thể tự hạ quyền chính mình")
    cur.execute("UPDATE TaiKhoan SET vaiTro=? WHERE tenDangNhap=?", ROLE_JS2DB[role], u)


@action("reset_pw", "admin")
def a_reset_pw(cur, s, b):
    cur.execute("UPDATE TaiKhoan SET matKhau=? WHERE tenDangNhap=?", hash_pw(DEFAULT_PW), b["username"])


@action("change_pw", "admin", "bgh", "gv", "hs")
def a_change_pw(cur, s, b):
    old, new = str(b.get("old") or ""), str(b.get("new") or "")
    if len(new) < 6:
        raise ApiError(400, "Mật khẩu mới tối thiểu 6 ký tự")
    r = one(cur, "SELECT matKhau FROM TaiKhoan WHERE maTK=?", s["maTK"])
    if not r or not check_pw(old, r[0]):
        raise ApiError(400, "Mật khẩu hiện tại không đúng")
    cur.execute("UPDATE TaiKhoan SET matKhau=? WHERE maTK=?", hash_pw(new), s["maTK"])


@action("add_account", "admin")
def a_add_account(cur, s, b):
    u, role = str(b.get("username") or "").strip(), b.get("role")
    if not re.fullmatch(r"[A-Za-z0-9_.]{3,50}", u):
        raise ApiError(400, "Tên đăng nhập 3–50 ký tự, chỉ gồm chữ không dấu, số, dấu gạch dưới hoặc dấu chấm")
    if role not in ("bgh", "admin"):
        raise ApiError(400, "Chỉ tạo tài khoản Ban giám hiệu hoặc Quản trị viên tại đây")
    if one(cur, "SELECT 1 FROM TaiKhoan WHERE tenDangNhap=?", u):
        raise ApiError(400, "Tên đăng nhập đã tồn tại, hãy nhập tên khác")
    cur.execute("INSERT INTO TaiKhoan(tenDangNhap, matKhau, vaiTro) VALUES (?,?,?)",
                u, hash_pw(DEFAULT_PW), ROLE_JS2DB[role])


@action("toggle_lock", "admin")
def a_toggle_lock(cur, s, b):
    if b["username"].lower() == s["username"].lower():
        raise ApiError(400, "Không thể khóa chính mình")
    cur.execute("UPDATE TaiKhoan SET trangThai = CASE trangThai WHEN N'Hoạt động' THEN N'Khóa' "
                "ELSE N'Hoạt động' END WHERE tenDangNhap=?",
                b["username"])
    for t, v in list(SESSIONS.items()):  # đăng xuất các phiên đang mở của tài khoản đó
        if v["username"].lower() == b["username"].lower():
            SESSIONS.pop(t, None)


@action("add_teacher", "admin")
def a_add_teacher(cur, s, b):
    name = (b.get("name") or "").strip()
    if not name:
        raise ApiError(400, "Nhập họ tên")
    used = {r[0].lower() for r in rows(cur, "SELECT tenDangNhap FROM TaiKhoan")} | {
        r[0].lower() for r in rows(cur, "SELECT maGV FROM GiaoVien")}
    k = len(rows(cur, "SELECT 1 FROM GiaoVien")) + 1
    while f"gv{k:02d}" in used:
        k += 1
    gid = f"gv{k:02d}"
    maTK = new_identity(
        cur, "INSERT INTO TaiKhoan(tenDangNhap, matKhau, vaiTro) VALUES (?,?,N'Giáo viên')",
        gid, hash_pw(DEFAULT_PW))
    cur.execute("INSERT INTO GiaoVien(maGV, hoTen, maTK) VALUES (?,?,?)", gid, name, maTK)


@action("edit_teacher", "admin")
def a_edit_teacher(cur, s, b):
    name = (b.get("name") or "").strip()
    if not name:
        raise ApiError(400, "Nhập họ tên")
    cur.execute("UPDATE GiaoVien SET hoTen=? WHERE maGV=?", name, b["id"])


@action("del_teacher", "admin")
def a_del_teacher(cur, s, b):
    gid = b["id"]
    if one(cur, "SELECT 1 FROM PhanCong WHERE maGV=?", gid):
        raise ApiError(400, "Giáo viên đang có phân công, hãy đổi phân công trước")
    if one(cur, "SELECT 1 FROM LopHoc WHERE maGVCN=?", gid):
        raise ApiError(400, "Giáo viên đang là GVCN, hãy đổi GVCN trước")
    r = one(cur, "SELECT maTK FROM GiaoVien WHERE maGV=?", gid)
    if not r:
        raise ApiError(404, "Không tìm thấy giáo viên")
    if one(cur, "SELECT 1 FROM LichSuSuaDiem WHERE maTKSua=?", r[0]):
        raise ApiError(400, "Giáo viên đã có lịch sử sửa điểm, không thể xóa; hãy khóa tài khoản thay thế")
    cur.execute("DELETE FROM GiaoVien WHERE maGV=?", gid)
    cur.execute("DELETE FROM TaiKhoan WHERE maTK=?", r[0])


# ---- Quản trị: học sinh ---------------------------------------------------------
@action("student_save", "admin")
def a_student_save(cur, s, b):
    name, dob, gender, cid, sid = (
        (b.get("name") or "").strip(), b.get("dob"), b.get("gender"), b.get("classId"), b.get("id"))
    if not name or not dob:
        raise ApiError(400, "Nhập đủ họ tên và ngày sinh")
    if gender not in ("Nam", "Nữ"):
        raise ApiError(400, "Giới tính không hợp lệ")
    lop = one(cur, "SELECT khoi FROM LopHoc WHERE maLop=?", cid)
    if not lop:
        raise ApiError(400, "Lớp không tồn tại")

    def active_count(c):
        return one(cur, "SELECT COUNT(*) FROM HocSinh WHERE maLop=? AND trangThai=N'Đang học'", c)[0]

    if sid:
        old = one(cur, "SELECT maLop, trangThai FROM HocSinh WHERE maHS=?", sid)
        if not old:
            raise ApiError(404, "Không tìm thấy học sinh")
        if cid != old[0]:  # chuyển lớp (RB9: không vượt sĩ số tối đa)
            if old[1] == "Đang học" and active_count(cid) >= MAX_SI_SO:
                raise ApiError(400, f"Lớp đã đủ sĩ số tối đa {MAX_SI_SO} học sinh")
            stt = (one(cur, "SELECT ISNULL(MAX(stt),0) FROM HocSinh WHERE maLop=?", cid)[0] or 0) + 1
            cur.execute("UPDATE HocSinh SET maLop=?, stt=? WHERE maHS=?", cid, stt, sid)
            # kết quả học kỳ đã có của học sinh được giữ nguyên (điểm lớp cũ không đổi)
        cur.execute("UPDATE HocSinh SET hoTen=?, ngaySinh=?, gioiTinh=? WHERE maHS=?", name, dob, gender, sid)
        return
    if active_count(cid) >= MAX_SI_SO:
        raise ApiError(400, f"Lớp đã đủ sĩ số tối đa {MAX_SI_SO} học sinh")
    stt = (one(cur, "SELECT ISNULL(MAX(stt),0) FROM HocSinh WHERE maLop=?", cid)[0] or 0) + 1
    while True:
        nid = f"{GRADE_LETTER[lop[0]]}{cid.split('-')[1]}{stt:02d}"
        if (not one(cur, "SELECT 1 FROM HocSinh WHERE maHS=?", nid)
                and not one(cur, "SELECT 1 FROM TaiKhoan WHERE tenDangNhap=?", nid)):
            break
        stt += 1
    maTK = new_identity(
        cur, "INSERT INTO TaiKhoan(tenDangNhap, matKhau, vaiTro) VALUES (?,?,N'Học sinh')",
        nid, hash_pw(DEFAULT_PW))
    cur.execute("INSERT INTO HocSinh(maHS, hoTen, ngaySinh, gioiTinh, stt, maLop, maTK) VALUES (?,?,?,?,?,?,?)",
                nid, name, dob, gender, stt, cid, maTK)


@action("toggle_student", "admin")
def a_toggle_student(cur, s, b):
    r = one(cur, "SELECT trangThai FROM HocSinh WHERE maHS=?", b["id"])
    if not r:
        raise ApiError(404, "Không tìm thấy học sinh")
    now = "Đang học" if r[0] == "Nghỉ học" else "Nghỉ học"
    cur.execute("UPDATE HocSinh SET trangThai=? WHERE maHS=?", now, b["id"])
    cls = one(cur, "SELECT maLop FROM HocSinh WHERE maHS=?", b["id"])[0]
    for hk in (1, 2):
        sync_kq(cur, cls, hk)


@action("del_student", "admin")
def a_del_student(cur, s, b):
    sid = b["id"]
    if one(cur, "SELECT 1 FROM Diem WHERE maHS=?", sid) or one(cur, "SELECT 1 FROM KetQuaHocTap WHERE maHS=?", sid):
        raise ApiError(400, "Học sinh đã có dữ liệu điểm, không thể xóa")
    r = one(cur, "SELECT maTK FROM HocSinh WHERE maHS=?", sid)
    if not r:
        raise ApiError(404, "Không tìm thấy học sinh")
    cur.execute("DELETE FROM HocSinh WHERE maHS=?", sid)
    cur.execute("DELETE FROM TaiKhoan WHERE maTK=?", r[0])


# ---- Quản trị: lớp, môn, phân công, học kỳ -------------------------------------
@action("add_year", "admin")
def a_add_year(cur, s, b):
    name = str(b.get("name") or "").strip()
    try:
        ys, ye = dt.date.fromisoformat(b["start"]), dt.date.fromisoformat(b["end"])
        h1s, h1e = dt.date.fromisoformat(b["hk1s"]), dt.date.fromisoformat(b["hk1e"])
        h2s, h2e = dt.date.fromisoformat(b["hk2s"]), dt.date.fromisoformat(b["hk2e"])
    except (KeyError, TypeError, ValueError):
        raise ApiError(400, "Nhập đủ ngày bắt đầu, kết thúc của năm học và của hai học kỳ")
    if not name or ye <= ys:
        raise ApiError(400, "Tên và khoảng thời gian năm học không hợp lệ")
    for a, e in ((h1s, h1e), (h2s, h2e)):
        if e <= a or a < ys or e > ye:
            raise ApiError(400, "Học kỳ phải kết thúc sau khi bắt đầu và nằm trong năm học")
    if h1s <= h2e and h2s <= h1e:
        raise ApiError(400, "Hai học kỳ không được chồng lấn")
    latest = one(cur, "SELECT MAX(ngayBatDau) FROM NamHoc")[0]
    if latest and ys <= latest:
        raise ApiError(400, "Năm học mới phải bắt đầu sau năm học hiện hành")
    ma = f"NH{ys.year % 100:02d}{(ys.year + 1) % 100:02d}"
    if one(cur, "SELECT 1 FROM NamHoc WHERE maNamHoc=?", ma):
        raise ApiError(400, "Năm học này đã tồn tại")
    cur.execute("INSERT INTO NamHoc(maNamHoc, tenNamHoc, ngayBatDau, ngayKetThuc) VALUES (?,?,?,?)", ma, name, ys, ye)
    cur.execute("INSERT INTO HocKy(maHK, tenHK, ngayBatDau, ngayKetThuc, maNamHoc) VALUES (?,?,?,?,?)",
                ma + "-HK1", "Học kỳ 1", h1s, h1e, ma)
    cur.execute("INSERT INTO HocKy(maHK, tenHK, ngayBatDau, ngayKetThuc, maNamHoc) VALUES (?,?,?,?,?)",
                ma + "-HK2", "Học kỳ 2", h2s, h2e, ma)


@action("del_year", "admin")
def a_del_year(cur, s, b):
    if one(cur, "SELECT COUNT(*) FROM NamHoc")[0] <= 1:
        raise ApiError(400, "Phải còn ít nhất một năm học")
    ma = one(cur, "SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC")[0]
    if one(cur, "SELECT 1 FROM PhanCong p JOIN HocKy h ON h.maHK=p.maHK WHERE h.maNamHoc=?", ma) or \
       one(cur, "SELECT 1 FROM KetQuaHocTap k JOIN HocKy h ON h.maHK=k.maHK WHERE h.maNamHoc=?", ma):
        raise ApiError(400, "Năm học đã có phân công hoặc điểm, không thể xóa")
    cur.execute("EXEC sp_set_session_context @key=N'xoaNamHoc', @value=1")
    cur.execute("DELETE FROM HocKy WHERE maNamHoc=?", ma)
    cur.execute("DELETE FROM NamHoc WHERE maNamHoc=?", ma)


@action("set_gvcn", "admin")
def a_set_gvcn(cur, s, b):
    cur.execute("UPDATE LopHoc SET maGVCN=? WHERE maLop=?", b.get("gv") or None, b["cid"])


@action("add_class", "admin")
def a_add_class(cur, s, b):
    g, n = int(b["grade"]), int(b["num"])
    if g not in (10, 11, 12) or n < 1:
        raise ApiError(400, "Lớp không hợp lệ")
    cid = f"{g}-{n}"
    if one(cur, "SELECT 1 FROM LopHoc WHERE maLop=?", cid):
        raise ApiError(400, "Lớp đã tồn tại")
    cur.execute("INSERT INTO LopHoc(maLop, tenLop, khoi) VALUES (?,?,?)", cid, cid, g)


@action("del_class", "admin")
def a_del_class(cur, s, b):
    cid = b["id"]
    if one(cur, "SELECT 1 FROM HocSinh WHERE maLop=?", cid):
        raise ApiError(400, "Lớp còn học sinh, không thể xóa")
    if one(cur, "SELECT 1 FROM PhanCong WHERE maLop=?", cid):
        raise ApiError(400, "Lớp còn phân công giảng dạy, hãy xóa phân công trước")
    cur.execute("DELETE FROM LopHoc WHERE maLop=?", cid)


@action("add_subject", "admin")
def a_add_subject(cur, s, b):
    name, hs, st = (b.get("name") or "").strip(), float(b["heSoMon"]), int(b["soTiet"])
    if not name or hs <= 0 or st <= 0:
        raise ApiError(400, "Thông tin môn học không hợp lệ")
    if one(cur, "SELECT 1 FROM MonHoc WHERE maMon=?", b["id"]):
        raise ApiError(400, "Môn học đã tồn tại")
    cur.execute("INSERT INTO MonHoc(maMon, tenMon, soTiet, heSoMon) VALUES (?,?,?,?)", b["id"], name, st, hs)


@action("edit_subject", "admin")
def a_edit_subject(cur, s, b):
    name, hs, st = (b.get("name") or "").strip(), float(b["heSoMon"]), int(b["soTiet"])
    if not name or hs <= 0 or st <= 0:
        raise ApiError(400, "Thông tin môn học không hợp lệ")
    cur.execute("UPDATE MonHoc SET tenMon=?, soTiet=?, heSoMon=? WHERE maMon=?", name, st, hs, b["id"])


@action("del_subject", "admin")
def a_del_subject(cur, s, b):
    if one(cur, "SELECT 1 FROM PhanCong WHERE maMon=?", b["id"]):
        raise ApiError(400, "Môn học đang có phân công hoặc điểm, không thể xóa")
    cur.execute("DELETE FROM MonHoc WHERE maMon=?", b["id"])


@action("add_assign", "admin")
def a_add_assign(cur, s, b):
    hk = cur_hk(cur, b["hk"])
    if one(cur, "SELECT 1 FROM PhanCong WHERE maLop=? AND maMon=? AND maHK=?", b["cid"], b["sub"], hk):
        raise ApiError(400, "Lớp–môn này đã được phân công trong học kỳ đã chọn")
    cur.execute("INSERT INTO PhanCong(maGV, maMon, maLop, maHK) VALUES (?,?,?,?)", b["teacher"], b["sub"], b["cid"], hk)
    sync_kq(cur, b["cid"], int(b["hk"]))


@action("chg_assign", "admin")
def a_chg_assign(cur, s, b):
    cur.execute("UPDATE PhanCong SET maGV=? WHERE maLop=? AND maMon=? AND maHK=?",
                b["teacher"], b["cid"], b["sub"], cur_hk(cur, b["hk"]))


@action("del_assign", "admin")
def a_del_assign(cur, s, b):
    hk = cur_hk(cur, b["hk"])
    r = one(cur, "SELECT maPC, maBD FROM PhanCong WHERE maLop=? AND maMon=? AND maHK=?", b["cid"], b["sub"], hk)
    if not r:
        return
    if r[1] is not None and one(cur, "SELECT 1 FROM Diem WHERE maBD=?", r[1]):
        raise ApiError(400, "Lớp–môn này đã có điểm trong học kỳ, không thể xóa phân công")
    cur.execute("DELETE FROM PhanCong WHERE maPC=?", r[0])
    if r[1] is not None:
        cur.execute("DELETE FROM BangDiem WHERE maBD=?", r[1])
    sync_kq(cur, b["cid"], int(b["hk"]))


@action("save_year", "admin")
def a_save_year(cur, s, b):
    year = (b.get("year") or "").strip()
    if not year:
        raise ApiError(400, "Nhập năm học")
    cur.execute("UPDATE NamHoc SET tenNamHoc=? WHERE maNamHoc="
                "(SELECT TOP 1 maNamHoc FROM NamHoc ORDER BY ngayBatDau DESC)", year)


@action("save_window", "admin")
def a_save_window(cur, s, b):
    hk, st, en = int(b["hk"]), b.get("start"), b.get("end")
    if not st or not en or st >= en:
        raise ApiError(400, "Ngày kết thúc phải sau ngày bắt đầu")
    o = one(cur, "SELECT ngayBatDau, ngayKetThuc FROM HocKy WHERE maHK=?", cur_hk(cur, 3 - hk))
    if o and st <= iso(o[1]) and iso(o[0]) <= en:
        raise ApiError(400, "Thời gian học kỳ không được chồng lấn với học kỳ còn lại")
    cur.execute("UPDATE HocKy SET ngayBatDau=?, ngayKetThuc=? WHERE maHK=?", st, en, cur_hk(cur, hk))


# ----------------------------------------------------------------- giao diện tĩnh
# Chỉ phục vụ đúng 3 file giao diện, không để lộ server.py / database.sql
@app.get("/")
def page_index():
    return FileResponse(os.path.join(BASE, "index.html"))


@app.get("/index.js")
def page_js():
    return FileResponse(os.path.join(BASE, "index.js"), media_type="text/javascript")


@app.get("/index.css")
def page_css():
    return FileResponse(os.path.join(BASE, "index.css"), media_type="text/css")