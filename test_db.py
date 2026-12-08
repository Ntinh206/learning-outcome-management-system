#!/usr/bin/env python3
#Kiểm thử từng ràng buộc RB1–RB11 trên SQL Server (bản SSMS của database.sql).
import sys, re, os, collections
from decimal import Decimal
import pyodbc

sys.stdout.reconfigure(encoding='utf-8')
SCHEMA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'database.sql')
DB_NAME, TEST_DB = 'QLKQ_HanThuyen', 'QLKQ_HanThuyen_Test'


def connect(extra):
    driver = next((d for d in ['ODBC Driver 18 for SQL Server', 'ODBC Driver 17 for SQL Server', 'SQL Server'] if d in pyodbc.drivers()), None)
    if not driver:
        sys.exit('Chưa cài ODBC Driver for SQL Server. Drivers hiện có: %s' % pyodbc.drivers())
    cs = extra or r'SERVER=localhost\SQLEXPRESS;Trusted_Connection=yes'
    return pyodbc.connect('DRIVER={%s};%s;TrustServerCertificate=yes;DATABASE=master' % (driver, cs), autocommit=True)


db = connect(sys.argv[1] if len(sys.argv) > 1 else None)

# ---------- dựng database kiểm thử ----------
db.execute(f"IF DB_ID(N'{TEST_DB}') IS NOT NULL BEGIN ALTER DATABASE [{TEST_DB}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{TEST_DB}]; END")
script = open(SCHEMA_FILE, encoding='utf-8-sig').read().replace(DB_NAME, TEST_DB)
for batch in re.split(r'^\s*GO\s*$', script, flags=re.M | re.I):
    if batch.strip():
        db.execute(batch)

R = collections.OrderedDict()   # RB -> [(mô tả, đạt?)]


def nprefix(sql):
    """Mọi chuỗi '...' trong câu SQL thành N'...' để giữ tiếng Việt."""
    return re.sub(r"(?<![\w'])'((?:[^']|'')*)'", r"N'\1'", sql)


def run(sql, a=()):
    try:
        cur = db.execute(nprefix(sql), a)
        while cur.nextset():
            pass
        return None
    except pyodbc.Error as e:
        return str(e)


def t(rb, desc, sql, a=(), ok=False, keep=False, msg=None):
    """ok=True: câu lệnh phải thành công; ok=False: phải bị chặn (và chứa msg nếu có)."""
    if ok and not keep:
        db.execute('BEGIN TRANSACTION')
    err = run(sql, a)
    if ok and not keep:
        db.execute('IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION')
    good = (err is None) if ok else (err is not None and (msg is None or msg in err))
    R.setdefault(rb, []).append((desc + ('' if good else f'   <-- {err}'), good))


def q(sql, a=()):
    rows = db.execute(nprefix(sql), a).fetchall()
    return [tuple(float(x) if isinstance(x, Decimal) else x for x in r) for r in rows]


def scalar_insert(sql, a=()):
    cur = db.execute('SET NOCOUNT ON; ' + nprefix(sql) + '; SELECT CAST(SCOPE_IDENTITY() AS INT)', a)
    return cur.fetchone()[0]


def acc(u, role): return scalar_insert("INSERT INTO TaiKhoan(tenDangNhap,matKhau,vaiTro) VALUES(?,?,?)", (u, '123', role))
def new_bd(): return scalar_insert("INSERT INTO BangDiem DEFAULT VALUES")
def ctx(tk, ly=''): db.execute('DELETE FROM PhienSua'); db.execute('INSERT INTO PhienSua VALUES(?,?)', (tk, ly))
def hs(m, lop, tk=None): db.execute("INSERT INTO HocSinh(maHS,hoTen,ngaySinh,gioiTinh,maLop,maTK,stt) VALUES(?,?,?,?,?,?,1)",
                                    (m, 'HS ' + m, '2011-01-01', 'Nam', lop, tk or acc(m, 'Học sinh')))
def diem(bd, m, loai, v, h): return run("INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES(?,?,?,?,?)", (loai, v, h, bd, m))
def cnt(sql, a=()): return q(sql, a)[0][0]


# ---------- dữ liệu nền ----------
BGH, ADMIN = 2, 1
tg1, tg2 = acc('gv01', 'Giáo viên'), acc('gv02', 'Giáo viên')
db.execute(nprefix("INSERT INTO GiaoVien(maGV,hoTen,maTK) VALUES('gv01','GV 1',?),('gv02','GV 2',?)"), (tg1, tg2))
hs('C101', '10-1'); hs('C102', '10-1'); hs('C201', '10-2')
bd1, bd2, bd3, bd4 = new_bd(), new_bd(), new_bd(), new_bd()
db.execute(nprefix(f"INSERT INTO PhanCong(maGV,maMon,maLop,maHK,maBD) VALUES('gv01','toan','10-1','HK1',{bd1}),('gv02','van','10-1','HK1',{bd2})"))

# ---------- RB1: miền giá trị ----------
ctx(tg1)
for d, v, h, l in [('giaTri = 11', 11, 1, 'Miệng'), ('giaTri = -1', -1, 1, 'Miệng'), ('heSo = 0', 5, 0, 'Miệng'), ('loaiDiem không thuộc danh sách', 5, 1, 'Khác')]:
    t('RB1', 'Diem: ' + d + ' bị chặn', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES(?,?,?,{bd1},'C101')", (l, v, h))
t('RB1', 'Diem: giaTri 0 và 10 hợp lệ', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Giữa kỳ',10,2,{bd1},'C101')", ok=True)
t('RB1', 'MonHoc.heSoMon = 0 bị chặn', "INSERT INTO MonHoc VALUES('x','x',2,0)")
t('RB1', 'MonHoc.soTiet = 0 bị chặn', "INSERT INTO MonHoc VALUES('x','x',0,1)")
t('RB1', 'LopHoc.siSo < 0 bị chặn', "UPDATE LopHoc SET siSo=-1 WHERE maLop='10-1'")
t('RB1', 'LopHoc.khoi = 9 bị chặn', "INSERT INTO LopHoc(maLop,tenLop,khoi) VALUES('9-1','9-1',9)")
t('RB1', 'BangDiem.trangThai sai bị chặn', "INSERT INTO BangDiem(trangThai) VALUES('X')")
t('RB1', 'TaiKhoan.vaiTro sai bị chặn', "INSERT INTO TaiKhoan(tenDangNhap,matKhau,vaiTro) VALUES('z','1','Khách')")
t('RB1', 'KetQuaHocTap.xepLoai sai bị chặn', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(5,'Tốt','C101','HK1')")

# ---------- RB2: liên thuộc tính ----------
t('RB2', 'NamHoc: ngayKetThuc <= ngayBatDau bị chặn', "INSERT INTO NamHoc VALUES('N9','x','2027-01-01','2026-01-01')")
t('RB2', 'HocKy: ngayKetThuc <= ngayBatDau bị chặn', "INSERT INTO HocKy VALUES('H9','x','2027-01-01','2026-01-01','NH2627')")
t('RB2', 'BangDiem: ngayPheDuyet < ngayGui bị chặn', "INSERT INTO BangDiem(trangThai,ngayGui,ngayPheDuyet,maTKPheDuyet) VALUES('Đã duyệt','2026-10-10','2026-10-01',2)")

# ---------- RB3: duy nhất theo nghiệp vụ ----------
t('RB3', 'PhanCong trùng (môn, lớp, học kỳ) bị chặn', f"INSERT INTO PhanCong(maGV,maMon,maLop,maHK,maBD) VALUES('gv02','toan','10-1','HK1',{bd3})")
t('RB3', 'Cùng môn, lớp nhưng khác học kỳ được phép', f"INSERT INTO PhanCong(maGV,maMon,maLop,maHK,maBD) VALUES('gv02','toan','10-1','HK2',{bd4})", ok=True)
t('RB3', 'Một maTK không gắn hai giáo viên', f"INSERT INTO GiaoVien(maGV,hoTen,maTK) VALUES('gv99','x',{tg1})")
t('RB3', 'Một maTK không gắn học sinh khi đã là giáo viên', f"INSERT INTO HocSinh(maHS,hoTen,ngaySinh,maLop,maTK) VALUES('H99','x','2011-01-01','10-1',{tg1})")
tph = acc('ph_a', 'Phụ huynh'); db.execute(nprefix("INSERT INTO PhuHuynh(maPH,hoTen,maTK) VALUES('PH1','PH 1',?)"), (tph,))
t('RB3', 'Một maTK không gắn hai phụ huynh', f"INSERT INTO PhuHuynh(maPH,hoTen,maTK) VALUES('PH98','x',{tph})")

# ---------- RB4: năm học – học kỳ ----------
t('RB4', 'Năm học đã đủ 2 học kỳ, thêm học kỳ thứ 3 bị chặn', "INSERT INTO HocKy VALUES('H3','x','2027-02-01','2027-02-10','NH2627')")
db.execute(nprefix("INSERT INTO NamHoc VALUES('NH2728','2027 - 2028','2027-09-05','2028-05-25')"))
t('RB4', 'Học kỳ nằm trong năm học được phép', "INSERT INTO HocKy VALUES('H5','x','2027-09-05','2027-12-25','NH2728')", ok=True, keep=True)
t('RB4', 'Học kỳ chồng lấn bị chặn', "INSERT INTO HocKy VALUES('H6','x','2027-12-01','2028-01-10','NH2728')")
t('RB4', 'Học kỳ nằm ngoài năm học bị chặn', "INSERT INTO HocKy VALUES('H7','x','2029-01-01','2029-02-01','NH2728')")
t('RB4', 'Cập nhật ngày học kỳ ra ngoài năm học bị chặn', "UPDATE HocKy SET ngayKetThuc='2029-01-01' WHERE maHK='H5'")

# ---------- RB5: vai trò tài khoản ----------
t('RB5', 'Giáo viên gắn tài khoản vai trò Học sinh bị chặn', f"INSERT INTO GiaoVien(maGV,hoTen,maTK) VALUES('gv98','x',{acc('x1', 'Học sinh')})")
t('RB5', 'Học sinh gắn tài khoản vai trò Phụ huynh bị chặn', f"INSERT INTO HocSinh(maHS,hoTen,ngaySinh,maLop,maTK) VALUES('H98','x','2011-01-01','10-1',{acc('x2', 'Phụ huynh')})")
t('RB5', 'Đổi vai trò tài khoản giáo viên sang Quản trị bị chặn', f"UPDATE TaiKhoan SET vaiTro='Quản trị' WHERE maTK={tg1}")
db.execute(nprefix("UPDATE TaiKhoan SET trangThai='Khóa' WHERE maTK=?"), (tg1,)); ctx(tg1)
t('RB5', 'Tài khoản bị khóa không nhập được điểm', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',5,1,{bd1},'C101')")
db.execute(nprefix("UPDATE TaiKhoan SET trangThai='Hoạt động' WHERE maTK=?"), (tg1,))
# (bác bỏ người duyệt không phải BGH được thử ở RB6)

# ---------- RB7: nhập điểm ----------
ctx(tg1)
t('RB7', 'GV được phân công nhập điểm ở trạng thái Nháp', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',8,1,{bd1},'C101')", ok=True, keep=True)
ctx(tg2)
t('RB7', 'GV không được phân công bị chặn', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',8,1,{bd1},'C101')", msg='phân công')
ctx(tg1)
t('RB7', 'Học sinh thuộc lớp khác bị chặn', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',8,1,{bd1},'C201')", msg='thuộc lớp')
db.execute(nprefix("UPDATE HocSinh SET trangThai='Nghỉ học' WHERE maHS='C102'"))
t('RB7', 'Học sinh nghỉ học bị chặn', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',8,1,{bd1},'C102')", msg='đang học')
db.execute(nprefix("UPDATE HocSinh SET trangThai='Đang học' WHERE maHS='C102'"))
for _ in range(3): diem(bd1, 'C101', 'Miệng', 8, 1)
t('RB7', 'Điểm miệng thứ 5 bị chặn (tối đa 4 cột)', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Miệng',8,1,{bd1},'C101')", msg='4 cột')
diem(bd1, 'C101', 'Giữa kỳ', 6, 2); diem(bd1, 'C101', 'Cuối kỳ', 9, 3)
ctx(tg2); diem(bd2, 'C101', 'Giữa kỳ', 5, 2)
t('RB7', 'Sửa điểm khi bảng điểm Nháp được phép', f"UPDATE Diem SET giaTri=5 WHERE maBD={bd2}", ok=True)

# ---------- RB6: quy trình bảng điểm ----------
B = "UPDATE BangDiem SET %s WHERE maBD=" + str(bd2)
t('RB6', 'Nháp -> Đã duyệt trực tiếp bị chặn', B % "trangThai='Đã duyệt',maTKPheDuyet=2,ngayPheDuyet='2026-10-14',ngayGui='2026-10-10'", msg='không hợp lệ')
t('RB6', 'Nháp -> Đã gửi thiếu ngayGui bị chặn', B % "trangThai='Đã gửi'")
t('RB6', 'Nháp -> Đã gửi có ngayGui', B % "trangThai='Đã gửi',ngayGui='2026-10-10'", ok=True, keep=True)
ctx(tg2)
t('RB7', 'Bảng điểm Đã gửi bị khóa: không thêm điểm', f"INSERT INTO Diem(loaiDiem,giaTri,heSo,maBD,maHS) VALUES('Cuối kỳ',5,3,{bd2},'C101')", msg='Đã gửi')
t('RB7', 'Bảng điểm Đã gửi bị khóa: không sửa điểm', f"UPDATE Diem SET giaTri=9 WHERE maBD={bd2}", msg='chờ duyệt')
t('RB6', 'Từ chối không có lý do bị chặn', B % "trangThai='Từ chối',maTKPheDuyet=2,ngayPheDuyet='2026-10-12'")
t('RB6', 'Từ chối bởi tài khoản không phải BGH bị chặn', B % "trangThai='Từ chối',lyDoTuChoi='sai',maTKPheDuyet=1,ngayPheDuyet='2026-10-12'", msg='Ban giám hiệu')
t('RB6', 'Từ chối có lý do, bởi BGH', B % "trangThai='Từ chối',lyDoTuChoi='sai',maTKPheDuyet=2,ngayPheDuyet='2026-10-12'", ok=True, keep=True)
t('RB7', 'Bảng điểm Từ chối được phép sửa điểm', f"UPDATE Diem SET giaTri=6 WHERE maBD={bd2}", ok=True, keep=True)
n_ls = cnt("SELECT count(*) FROM LichSuSuaDiem")
R['RB7'].append(('Sửa điểm khi Từ chối không sinh lịch sử', n_ls == 0))
t('RB6', 'Từ chối -> Đã gửi nhưng còn lyDoTuChoi bị chặn', B % "trangThai='Đã gửi',ngayGui='2026-10-13'")
t('RB6', 'Đã gửi không được còn thông tin duyệt cũ', B % "trangThai='Đã gửi',lyDoTuChoi=NULL,ngayGui='2026-10-13'")
t('RB6', 'Từ chối -> Đã gửi (gửi lại) hợp lệ', B % "trangThai='Đã gửi',lyDoTuChoi=NULL,ngayGui='2026-10-13',ngayPheDuyet=NULL,maTKPheDuyet=NULL", ok=True, keep=True)

# ---------- RB8: lịch sử sửa điểm (bảng điểm 1) ----------
ctx(tg1)
db.execute(nprefix(f"UPDATE BangDiem SET trangThai='Đã gửi',ngayGui='2026-10-01' WHERE maBD={bd1}"))
db.execute(nprefix(f"UPDATE BangDiem SET trangThai='Đã duyệt',maTKPheDuyet=2,ngayPheDuyet='2026-10-02' WHERE maBD={bd1}"))
mid = cnt(f"SELECT min(maDiem) FROM Diem WHERE maBD={bd1} AND loaiDiem='Miệng'")
ctx(tg1, '')
t('RB8', 'Sửa điểm đã duyệt không có lý do bị chặn', "UPDATE Diem SET giaTri=7 WHERE maDiem=?", (mid,))
ctx(tg1, 'Nhập nhầm điểm miệng')
t('RB8', 'Sửa điểm đã duyệt có lý do được phép', "UPDATE Diem SET giaTri=7 WHERE maDiem=?", (mid,), ok=True, keep=True)
ls = q("SELECT diemCu,diemMoi,lyDo,maTKSua FROM LichSuSuaDiem")
R['RB8'].append((f'Tự sinh 1 bản ghi lịch sử đúng giá trị cũ/mới/lý do/người sửa {ls}', ls == [(8.0, 7.0, 'Nhập nhầm điểm miệng', tg1)]))
R['RB8'].append(('Sau khi sửa, bảng điểm quay về Đã gửi chờ duyệt lại', cnt(f"SELECT CASE WHEN trangThai='Đã gửi' THEN 1 ELSE 0 END FROM BangDiem WHERE maBD={bd1}") == 1))
t('RB8', 'Bảng điểm đã quay về Đã gửi thì khóa sửa tiếp', "UPDATE Diem SET giaTri=6 WHERE maDiem=?", (mid,), msg='chờ duyệt')
db.execute(nprefix(f"UPDATE BangDiem SET trangThai='Đã duyệt',maTKPheDuyet=2,ngayPheDuyet=CAST(GETDATE() AS DATE) WHERE maBD={bd1}"))
t('RB8', 'Ghi cùng giá trị không sinh lịch sử', "UPDATE Diem SET giaTri=7 WHERE maDiem=?", (mid,), ok=True, keep=True)
R['RB8'].append(('Vẫn còn đúng 1 bản ghi lịch sử', cnt("SELECT count(*) FROM LichSuSuaDiem") == 1))
t('RB8', 'Không được UPDATE lịch sử', "UPDATE LichSuSuaDiem SET lyDo='x'")
t('RB8', 'Không được DELETE lịch sử', "DELETE FROM LichSuSuaDiem")
t('RB8', 'Xóa điểm đã có lịch sử bị chặn', "DELETE FROM Diem WHERE maDiem=?", (mid,))
t('RB8', 'diemCu = diemMoi bị chặn', "INSERT INTO LichSuSuaDiem(diemCu,diemMoi,lyDo,maDiem,maTKSua) VALUES(5,5,'x',?,?)", (mid, tg1))


# ---------- RB11 (phần chưa duyệt hết) rồi hoàn tất RB6 ----------
def expected(hk='HK1', ma='C101'):
    rows = q("""SELECT d.giaTri,d.heSo,m.heSoMon FROM Diem d JOIN BangDiem b ON b.maBD=d.maBD AND b.trangThai='Đã duyệt'
                JOIN PhanCong p ON p.maBD=b.maBD JOIN MonHoc m ON m.maMon=p.maMon WHERE d.maHS=? AND p.maHK=?""", (ma, hk))
    v = round(sum(a * b * c for a, b, c in rows) / sum(b * c for _, b, c in rows) + 1e-9, 1)
    return v, ('Giỏi' if v >= 8 else 'Khá' if v >= 6.5 else 'Trung bình' if v >= 5 else 'Yếu' if v >= 3.5 else 'Kém')


v, xl = expected()
t('RB11', 'Còn bảng điểm của lớp chưa duyệt thì không tính kết quả', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(?,?,'C101','HK1')", (v, xl), msg='chưa được duyệt')
t('RB6', 'Đã gửi -> Đã duyệt thiếu người phê duyệt bị chặn', B % "trangThai='Đã duyệt',maTKPheDuyet=NULL,ngayPheDuyet='2026-10-14'")
t('RB6', 'Đã gửi -> Đã duyệt bởi BGH', B % "trangThai='Đã duyệt',maTKPheDuyet=2,ngayPheDuyet='2026-10-14'", ok=True, keep=True)
t('RB6', 'Đã duyệt -> Nháp bị chặn', B % "trangThai='Nháp',ngayPheDuyet=NULL,maTKPheDuyet=NULL", msg='không hợp lệ')

# ---------- RB11 ----------
v, xl = expected()
dtb = q("SELECT diemTrungBinh,xepLoai FROM v_KetQuaHK WHERE maHS='C101' AND maHK='HK1'")
R['RB11'] = R.get('RB11', [])
R['RB11'].append((f'View v_KetQuaHK khớp công thức độc lập {dtb} vs {[(v, xl)]}', dtb == [(v, xl)]))
if xl != 'Giỏi':
    t('RB11', 'Xếp loại nhập sai (không suy ra từ ĐTB) bị chặn', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(?,'Giỏi','C101','HK1')", (v,), msg='nhập tay')
t('RB11', 'ĐTB nhập sai bị chặn', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(?,?,'C101','HK1')", (v + 1, xl), msg='nhập tay')
t('RB11', 'Kết quả đúng công thức khi mọi bảng điểm đã duyệt', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(?,?,'C101','HK1')", (v, xl), ok=True, keep=True)
t('RB3', 'KetQuaHocTap trùng (maHS, maHK) bị chặn', "INSERT INTO KetQuaHocTap(diemTrungBinh,xepLoai,maHS,maHK) VALUES(?,?,'C101','HK1')", (v, xl))

# ---------- RB9: sĩ số ----------
siso = lambda l: cnt("SELECT siSo FROM LopHoc WHERE maLop=?", (l,))
R['RB9'] = [('Sĩ số 10-1 = 2 sau khi thêm học sinh', siso('10-1') == 2)]
db.execute(nprefix("UPDATE HocSinh SET trangThai='Nghỉ học' WHERE maHS='C102'"))
R['RB9'].append(('Học sinh nghỉ học -> sĩ số giảm', siso('10-1') == 1))
db.execute(nprefix("UPDATE HocSinh SET trangThai='Đang học' WHERE maHS='C102'"))
db.execute(nprefix("UPDATE HocSinh SET maLop='10-2' WHERE maHS='C102'"))
R['RB9'].append(('Chuyển lớp: cả hai lớp cập nhật', (siso('10-1'), siso('10-2')) == (1, 2)))
db.execute(nprefix("UPDATE HocSinh SET maLop='10-1' WHERE maHS='C102'"))
hs('TMP', '10-1'); db.execute("DELETE FROM HocSinh WHERE maHS='TMP'")
R['RB9'].append(('Thêm rồi xóa học sinh -> sĩ số về đúng', siso('10-1') == 2))
t('RB9', 'Sửa tay sĩ số sai bị chặn', "UPDATE LopHoc SET siSo=5 WHERE maLop='10-1'", msg='đang học')
for i in range(45): hs(f'A{i:02d}', '12-1')
R['RB9'].append(('Lớp 12-1 đạt 45 học sinh', siso('12-1') == 45))
t('RB9', 'Học sinh thứ 46 bị chặn (sĩ số tối đa 45)', f"INSERT INTO HocSinh(maHS,hoTen,ngaySinh,maLop,maTK) VALUES('A99','x','2011-01-01','12-1',{acc('a99', 'Học sinh')})")
R['RB9'].append(('Sau khi bị chặn sĩ số vẫn 45', siso('12-1') == 45 and cnt("SELECT count(*) FROM HocSinh WHERE maLop='12-1'") == 45))

# ---------- RB10: học sinh – phụ huynh ----------
db.execute(nprefix("INSERT INTO PhuHuynh(maPH,hoTen,maTK) VALUES('PH2','PH 2',?)"), (acc('ph_b', 'Phụ huynh'),))
db.execute("INSERT INTO HocSinh_PhuHuynh VALUES('C101','PH1'),('C102','PH1'),('C101','PH2'),('C102','PH2')")
vp = [r[1] for r in q("SELECT * FROM v_RB10_ViPham")]
R['RB10'] = [('View liệt kê học sinh chưa có phụ huynh (C201 và 45 HS lớp 12-1 chưa gắn)', 'C201' in vp and 'PH1' not in vp)]
t('RB10', 'Xóa liên kết khi cả hai bên còn liên kết khác được phép', "DELETE FROM HocSinh_PhuHuynh WHERE maHS='C101' AND maPH='PH1'", ok=True, keep=True)
t('RB10', 'Xóa liên kết cuối cùng của học sinh bị chặn', "DELETE FROM HocSinh_PhuHuynh WHERE maHS='C101' AND maPH='PH2'", msg='cuối cùng')
t('RB10', 'Xóa liên kết cuối cùng của phụ huynh bị chặn', "DELETE FROM HocSinh_PhuHuynh WHERE maHS='C102' AND maPH='PH1'", msg='cuối cùng')

# ---------- Kết quả ----------
tot = bad = 0
for rb in sorted(R, key=lambda x: int(x[2:])):
    ok = sum(g for _, g in R[rb]); print(f'\n{rb}: {ok}/{len(R[rb])}')
    for d, g in R[rb]:
        print('  ' + ('PASS ' if g else 'FAIL ') + d)
    tot += len(R[rb]); bad += len(R[rb]) - ok
print(f'\nTổng: {tot - bad}/{tot} đạt'); sys.exit(1 if bad else 0)