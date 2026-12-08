-- CSDL hệ thống QLKQ học tập THPT Hàn Thuyên (SQL Server / SSMS)
-- Chạy cả file bằng F5 trên một server trống (chưa có database QLKQ_HanThuyen).
IF DB_ID(N'QLKQ_HanThuyen') IS NULL CREATE DATABASE QLKQ_HanThuyen;
GO
USE QLKQ_HanThuyen;
GO

CREATE TABLE TaiKhoan (
  maTK INT IDENTITY(1,1) PRIMARY KEY, tenDangNhap NVARCHAR(50) NOT NULL UNIQUE, matKhau NVARCHAR(200) NOT NULL,
  vaiTro NVARCHAR(20) NOT NULL CHECK (vaiTro IN (N'Quản trị',N'Ban giám hiệu',N'Giáo viên',N'Học sinh',N'Phụ huynh')),
  trangThai NVARCHAR(20) NOT NULL DEFAULT N'Hoạt động' CHECK (trangThai IN (N'Hoạt động',N'Khóa')));
CREATE TABLE GiaoVien (maGV NVARCHAR(20) PRIMARY KEY, hoTen NVARCHAR(100) NOT NULL, soDienThoai NVARCHAR(20), email NVARCHAR(100), chucVu NVARCHAR(50),
  maTK INT NOT NULL UNIQUE REFERENCES TaiKhoan(maTK));
CREATE TABLE PhuHuynh (maPH NVARCHAR(20) PRIMARY KEY, hoTen NVARCHAR(100) NOT NULL, soDienThoai NVARCHAR(20), quanHe NVARCHAR(50),
  maTK INT NOT NULL UNIQUE REFERENCES TaiKhoan(maTK));
CREATE TABLE NamHoc (maNamHoc NVARCHAR(20) PRIMARY KEY, tenNamHoc NVARCHAR(50) NOT NULL, ngayBatDau DATE NOT NULL, ngayKetThuc DATE NOT NULL,
  CHECK (ngayKetThuc > ngayBatDau));                                                   -- RB2
CREATE TABLE HocKy (maHK NVARCHAR(20) PRIMARY KEY, tenHK NVARCHAR(50) NOT NULL, ngayBatDau DATE NOT NULL, ngayKetThuc DATE NOT NULL,
  maNamHoc NVARCHAR(20) NOT NULL REFERENCES NamHoc(maNamHoc),
  CHECK (ngayKetThuc > ngayBatDau));                                                   -- RB2
CREATE TABLE LopHoc (maLop NVARCHAR(20) PRIMARY KEY, tenLop NVARCHAR(50) NOT NULL, khoi INT NOT NULL CHECK (khoi IN (10,11,12)),
  siSo INT NOT NULL DEFAULT 0 CHECK (siSo >= 0 AND siSo <= 45),                        -- RB1, RB9
  maGV NVARCHAR(20) REFERENCES GiaoVien(maGV));
CREATE TABLE HocSinh (maHS NVARCHAR(20) PRIMARY KEY, hoTen NVARCHAR(100) NOT NULL, ngaySinh DATE NOT NULL, gioiTinh NVARCHAR(5) CHECK (gioiTinh IN (N'Nam',N'Nữ')),
  diaChi NVARCHAR(200), trangThai NVARCHAR(20) NOT NULL DEFAULT N'Đang học' CHECK (trangThai IN (N'Đang học',N'Nghỉ học')),
  stt INT, maLop NVARCHAR(20) NOT NULL REFERENCES LopHoc(maLop), maTK INT NOT NULL UNIQUE REFERENCES TaiKhoan(maTK));
CREATE TABLE HocSinh_PhuHuynh (maHS NVARCHAR(20) NOT NULL REFERENCES HocSinh(maHS), maPH NVARCHAR(20) NOT NULL REFERENCES PhuHuynh(maPH), PRIMARY KEY (maHS, maPH));
CREATE TABLE MonHoc (maMon NVARCHAR(20) PRIMARY KEY, tenMon NVARCHAR(100) NOT NULL, soTiet INT NOT NULL DEFAULT 2 CHECK (soTiet > 0),
  heSoMon DECIMAL(4,2) NOT NULL DEFAULT 1 CHECK (heSoMon > 0));                        -- RB1
CREATE TABLE BangDiem (maBD INT IDENTITY(1,1) PRIMARY KEY,
  trangThai NVARCHAR(20) NOT NULL DEFAULT N'Nháp' CHECK (trangThai IN (N'Nháp',N'Đã gửi',N'Đã duyệt',N'Từ chối')),
  ngayGui DATE, ngayPheDuyet DATE, lyDoTuChoi NVARCHAR(500), maTKPheDuyet INT REFERENCES TaiKhoan(maTK),
  CHECK (ngayPheDuyet IS NULL OR ngayGui IS NULL OR ngayPheDuyet >= ngayGui),          -- RB2
  CHECK (trangThai = N'Nháp' OR ngayGui IS NOT NULL),                                  -- RB6
  CHECK (trangThai NOT IN (N'Nháp',N'Đã gửi') OR (ngayPheDuyet IS NULL AND maTKPheDuyet IS NULL)), -- gửi lại thì xóa thông tin duyệt cũ
  CHECK (trangThai NOT IN (N'Đã duyệt',N'Từ chối') OR (maTKPheDuyet IS NOT NULL AND ngayPheDuyet IS NOT NULL)),
  CHECK ((trangThai = N'Từ chối' AND lyDoTuChoi IS NOT NULL AND LTRIM(RTRIM(lyDoTuChoi)) <> N'') OR (trangThai <> N'Từ chối' AND lyDoTuChoi IS NULL)));
CREATE TABLE PhanCong (maPC INT IDENTITY(1,1) PRIMARY KEY, ngayPhanCong DATE DEFAULT (CAST(GETDATE() AS DATE)),
  maGV NVARCHAR(20) NOT NULL REFERENCES GiaoVien(maGV), maMon NVARCHAR(20) NOT NULL REFERENCES MonHoc(maMon),
  maLop NVARCHAR(20) NOT NULL REFERENCES LopHoc(maLop), maHK NVARCHAR(20) NOT NULL REFERENCES HocKy(maHK),
  maBD INT REFERENCES BangDiem(maBD),
  UNIQUE (maMon, maLop, maHK));                                                        -- RB3
-- SQL Server chỉ cho 1 giá trị NULL trong UNIQUE thường => dùng unique index có lọc
CREATE UNIQUE INDEX UX_PhanCong_maBD ON PhanCong(maBD) WHERE maBD IS NOT NULL;
CREATE TABLE Diem (maDiem INT IDENTITY(1,1) PRIMARY KEY,
  loaiDiem NVARCHAR(20) NOT NULL CHECK (loaiDiem IN (N'Miệng',N'15 phút',N'1 tiết',N'Giữa kỳ',N'Cuối kỳ')),
  giaTri DECIMAL(4,2) NOT NULL CHECK (giaTri >= 0 AND giaTri <= 10), heSo DECIMAL(4,2) NOT NULL CHECK (heSo > 0),  -- RB1
  maBD INT NOT NULL REFERENCES BangDiem(maBD), maHS NVARCHAR(20) NOT NULL REFERENCES HocSinh(maHS));
CREATE TABLE LichSuSuaDiem (maLS INT IDENTITY(1,1) PRIMARY KEY, diemCu DECIMAL(4,2) NOT NULL, diemMoi DECIMAL(4,2) NOT NULL,
  thoiGianSua DATETIME2 NOT NULL DEFAULT SYSDATETIME(), lyDo NVARCHAR(500) NOT NULL CHECK (LTRIM(RTRIM(lyDo)) <> N''),
  maDiem INT NOT NULL REFERENCES Diem(maDiem), maTKSua INT NOT NULL REFERENCES TaiKhoan(maTK),
  CHECK (diemCu <> diemMoi));                                                          -- RB8
CREATE TABLE KetQuaHocTap (maKQ INT IDENTITY(1,1) PRIMARY KEY, diemTrungBinh DECIMAL(4,1) NOT NULL, xepLoai NVARCHAR(20) NOT NULL
  CHECK (xepLoai IN (N'Giỏi',N'Khá',N'Trung bình',N'Yếu',N'Kém')),
  maHS NVARCHAR(20) NOT NULL REFERENCES HocSinh(maHS), maHK NVARCHAR(20) NOT NULL REFERENCES HocKy(maHK),
  UNIQUE (maHS, maHK));                                                                -- RB3

-- Bảng kỹ thuật cho backend: người đang thao tác, dùng cho RB7, RB8 (ứng dụng ghi 1 dòng trước khi INSERT/UPDATE Diem)
CREATE TABLE PhienSua (maTK INT NOT NULL, lyDo NVARCHAR(500) NOT NULL);
GO

-- RB3, RB5: mỗi tài khoản gắn tối đa một đối tượng; vai trò khớp đối tượng
CREATE TRIGGER tg_tk_gv ON GiaoVien AFTER INSERT AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i JOIN TaiKhoan t ON t.maTK=i.maTK WHERE t.vaiTro <> N'Giáo viên')
  BEGIN ROLLBACK TRANSACTION; THROW 50001, N'Vai trò tài khoản phải là Giáo viên', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE EXISTS(SELECT 1 FROM HocSinh WHERE maTK=i.maTK) OR EXISTS(SELECT 1 FROM PhuHuynh WHERE maTK=i.maTK))
  BEGIN ROLLBACK TRANSACTION; THROW 50002, N'Tài khoản đã gắn đối tượng khác', 1; END;
END;
GO
CREATE TRIGGER tg_tk_hs ON HocSinh AFTER INSERT AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i JOIN TaiKhoan t ON t.maTK=i.maTK WHERE t.vaiTro <> N'Học sinh')
  BEGIN ROLLBACK TRANSACTION; THROW 50003, N'Vai trò tài khoản phải là Học sinh', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE EXISTS(SELECT 1 FROM GiaoVien WHERE maTK=i.maTK) OR EXISTS(SELECT 1 FROM PhuHuynh WHERE maTK=i.maTK))
  BEGIN ROLLBACK TRANSACTION; THROW 50004, N'Tài khoản đã gắn đối tượng khác', 1; END;
END;
GO
CREATE TRIGGER tg_tk_ph ON PhuHuynh AFTER INSERT AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i JOIN TaiKhoan t ON t.maTK=i.maTK WHERE t.vaiTro <> N'Phụ huynh')
  BEGIN ROLLBACK TRANSACTION; THROW 50005, N'Vai trò tài khoản phải là Phụ huynh', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE EXISTS(SELECT 1 FROM GiaoVien WHERE maTK=i.maTK) OR EXISTS(SELECT 1 FROM HocSinh WHERE maTK=i.maTK))
  BEGIN ROLLBACK TRANSACTION; THROW 50006, N'Tài khoản đã gắn đối tượng khác', 1; END;
END;
GO

-- RB5: không đổi vai trò tài khoản đã gắn với giáo viên / học sinh / phụ huynh
CREATE TRIGGER tg_tk_role ON TaiKhoan AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  IF UPDATE(vaiTro) AND EXISTS (SELECT 1 FROM inserted i WHERE
      (EXISTS(SELECT 1 FROM GiaoVien WHERE maTK=i.maTK) AND i.vaiTro<>N'Giáo viên') OR
      (EXISTS(SELECT 1 FROM HocSinh WHERE maTK=i.maTK) AND i.vaiTro<>N'Học sinh') OR
      (EXISTS(SELECT 1 FROM PhuHuynh WHERE maTK=i.maTK) AND i.vaiTro<>N'Phụ huynh'))
  BEGIN ROLLBACK TRANSACTION; THROW 50007, N'Tài khoản đã gắn đối tượng, không được đổi vai trò sai', 1; END;
END;
GO

-- RB4: mỗi năm học tối đa 2 học kỳ, nằm trong năm học, không chồng lấn (INSERT và UPDATE)
CREATE TRIGGER tg_hk_rb4 ON HocKy AFTER INSERT, UPDATE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i WHERE (SELECT COUNT(*) FROM HocKy WHERE maNamHoc=i.maNamHoc) > 2)
  BEGIN ROLLBACK TRANSACTION; THROW 50008, N'Mỗi năm học chỉ có 2 học kỳ', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE NOT EXISTS(SELECT 1 FROM NamHoc n WHERE n.maNamHoc=i.maNamHoc AND i.ngayBatDau>=n.ngayBatDau AND i.ngayKetThuc<=n.ngayKetThuc))
  BEGIN ROLLBACK TRANSACTION; THROW 50009, N'Học kỳ phải nằm trong năm học', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i JOIN HocKy h ON h.maNamHoc=i.maNamHoc AND h.maHK<>i.maHK AND i.ngayBatDau<=h.ngayKetThuc AND h.ngayBatDau<=i.ngayKetThuc)
  BEGIN ROLLBACK TRANSACTION; THROW 50010, N'Hai học kỳ không được chồng lấn', 1; END;
END;
GO

-- RB6: quy trình bảng điểm (Nháp→Đã gửi→Đã duyệt/Từ chối; Từ chối→Đã gửi; Đã duyệt→Đã gửi khi sửa lại)
CREATE TRIGGER tg_bd_flow ON BangDiem AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  IF NOT UPDATE(trangThai) RETURN;
  IF EXISTS (SELECT 1 FROM inserted i JOIN deleted d ON d.maBD=i.maBD WHERE d.trangThai <> i.trangThai AND NOT (
        (d.trangThai=N'Nháp' AND i.trangThai=N'Đã gửi')
     OR (d.trangThai=N'Đã gửi' AND i.trangThai IN (N'Đã duyệt',N'Từ chối'))
     OR (d.trangThai IN (N'Từ chối',N'Đã duyệt') AND i.trangThai=N'Đã gửi')))
  BEGIN ROLLBACK TRANSACTION; THROW 50011, N'Chuyển trạng thái bảng điểm không hợp lệ', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i JOIN deleted d ON d.maBD=i.maBD WHERE d.trangThai <> i.trangThai AND i.trangThai IN (N'Đã duyệt',N'Từ chối')
        AND (SELECT vaiTro FROM TaiKhoan WHERE maTK=i.maTKPheDuyet) <> N'Ban giám hiệu')
  BEGIN ROLLBACK TRANSACTION; THROW 50012, N'Người phê duyệt phải là Ban giám hiệu', 1; END;
END;
GO

-- RB7: chỉ GV được phân công / HS đang học đúng lớp; khóa khi Đã gửi
CREATE TRIGGER tg_diem_ins ON Diem AFTER INSERT AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i WHERE NOT EXISTS(
      SELECT 1 FROM PhienSua s JOIN TaiKhoan t ON t.maTK=s.maTK AND t.trangThai=N'Hoạt động'
      JOIN GiaoVien g ON g.maTK=s.maTK JOIN PhanCong p ON p.maGV=g.maGV WHERE p.maBD=i.maBD))
  BEGIN ROLLBACK TRANSACTION; THROW 50013, N'Chỉ giáo viên được phân công (tài khoản đang hoạt động) mới được nhập/sửa điểm', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i JOIN BangDiem b ON b.maBD=i.maBD WHERE b.trangThai IN (N'Đã gửi',N'Đã duyệt'))
  BEGIN ROLLBACK TRANSACTION; THROW 50014, N'Bảng điểm đang Đã gửi hoặc Đã duyệt, không thể thêm điểm', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE NOT EXISTS(
      SELECT 1 FROM PhanCong p JOIN HocSinh h ON h.maLop=p.maLop WHERE p.maBD=i.maBD AND h.maHS=i.maHS AND h.trangThai=N'Đang học'))
  BEGIN ROLLBACK TRANSACTION; THROW 50015, N'Học sinh không đang học hoặc không thuộc lớp được phân công', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE i.loaiDiem=N'Miệng'
      AND (SELECT COUNT(*) FROM Diem d WHERE d.maBD=i.maBD AND d.maHS=i.maHS AND d.loaiDiem=N'Miệng') > 4)
  BEGIN ROLLBACK TRANSACTION; THROW 50016, N'Điểm miệng tối đa 4 cột', 1; END;
END;
GO

-- RB7 + RB8 gộp một trigger (để kiểm tra trước, ghi lịch sử sau, tránh phụ thuộc thứ tự trigger)
CREATE TRIGGER tg_diem_upd ON Diem AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;   -- lỗi CHECK bên trong trigger (vd. lý do rỗng) phải hủy cả lệnh sửa điểm
  IF NOT UPDATE(giaTri) RETURN;
  IF EXISTS (SELECT 1 FROM inserted i WHERE NOT EXISTS(
      SELECT 1 FROM PhienSua s JOIN TaiKhoan t ON t.maTK=s.maTK AND t.trangThai=N'Hoạt động'
      JOIN GiaoVien g ON g.maTK=s.maTK JOIN PhanCong p ON p.maGV=g.maGV WHERE p.maBD=i.maBD))
  BEGIN ROLLBACK TRANSACTION; THROW 50017, N'Chỉ giáo viên được phân công (tài khoản đang hoạt động) mới được nhập/sửa điểm', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i JOIN BangDiem b ON b.maBD=i.maBD WHERE b.trangThai=N'Đã gửi')
  BEGIN ROLLBACK TRANSACTION; THROW 50018, N'Bảng điểm đang chờ duyệt, không thể sửa', 1; END;

  -- RB8: sửa điểm của bảng điểm Đã duyệt → ghi lịch sử, đưa bảng điểm về Đã gửi
  INSERT INTO LichSuSuaDiem(diemCu, diemMoi, lyDo, maDiem, maTKSua)
  SELECT d.giaTri, i.giaTri, s.lyDo, i.maDiem, s.maTK
  FROM inserted i JOIN deleted d ON d.maDiem=i.maDiem
  JOIN BangDiem b ON b.maBD=i.maBD
  CROSS JOIN (SELECT TOP 1 maTK, lyDo FROM PhienSua) s
  WHERE d.giaTri <> i.giaTri AND b.trangThai=N'Đã duyệt';

  UPDATE BangDiem SET trangThai=N'Đã gửi', ngayGui=CAST(GETDATE() AS DATE), ngayPheDuyet=NULL, maTKPheDuyet=NULL
  WHERE trangThai=N'Đã duyệt' AND maBD IN (SELECT i.maBD FROM inserted i JOIN deleted d ON d.maDiem=i.maDiem WHERE d.giaTri <> i.giaTri);
END;
GO

-- RB8: lịch sử không được sửa/xóa
CREATE TRIGGER tg_ls_noupd ON LichSuSuaDiem INSTEAD OF UPDATE AS
BEGIN THROW 50019, N'Không được sửa lịch sử', 1; END;
GO
CREATE TRIGGER tg_ls_nodel ON LichSuSuaDiem INSTEAD OF DELETE AS
BEGIN THROW 50020, N'Không được xóa lịch sử', 1; END;
GO
CREATE TRIGGER tg_diem_nodel ON Diem INSTEAD OF DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted d WHERE EXISTS(SELECT 1 FROM LichSuSuaDiem WHERE maDiem=d.maDiem))
    THROW 50021, N'Điểm đã có lịch sử sửa, không được xóa', 1;
  DELETE FROM Diem WHERE maDiem IN (SELECT maDiem FROM deleted);
END;
GO

-- RB9: sĩ số = số học sinh đang học, tự cập nhật
CREATE TRIGGER tg_siso ON HocSinh AFTER INSERT, UPDATE, DELETE AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;   -- lớp quá 45 học sinh: lỗi CHECK phải hủy cả lệnh thêm học sinh
  UPDATE LopHoc SET siSo = (SELECT COUNT(*) FROM HocSinh h WHERE h.maLop=LopHoc.maLop AND h.trangThai=N'Đang học')
  WHERE maLop IN (SELECT maLop FROM inserted UNION SELECT maLop FROM deleted);
END;
GO
-- RB9: sĩ số không được sửa tay
CREATE TRIGGER tg_siso_chk ON LopHoc AFTER UPDATE AS
BEGIN
  SET NOCOUNT ON;
  IF UPDATE(siSo) AND EXISTS (SELECT 1 FROM inserted i WHERE i.siSo <> (SELECT COUNT(*) FROM HocSinh WHERE maLop=i.maLop AND trangThai=N'Đang học'))
  BEGIN ROLLBACK TRANSACTION; THROW 50022, N'Sĩ số phải bằng số học sinh đang học', 1; END;
END;
GO

-- RB10: không xóa liên kết cuối cùng của học sinh hoặc phụ huynh
CREATE TRIGGER tg_hsph_del ON HocSinh_PhuHuynh AFTER DELETE AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM deleted d
      WHERE EXISTS(SELECT 1 FROM HocSinh WHERE maHS=d.maHS) AND EXISTS(SELECT 1 FROM PhuHuynh WHERE maPH=d.maPH)
        AND (NOT EXISTS(SELECT 1 FROM HocSinh_PhuHuynh WHERE maHS=d.maHS) OR NOT EXISTS(SELECT 1 FROM HocSinh_PhuHuynh WHERE maPH=d.maPH)))
  BEGIN ROLLBACK TRANSACTION; THROW 50023, N'Không được xóa liên kết cuối cùng', 1; END;
END;
GO

-- ĐTB học kỳ = Σ(giaTri×heSo×heSoMon)/Σ(heSo×heSoMon) trên bảng điểm Đã duyệt; xếp loại suy ra từ ĐTB (RB11)
CREATE VIEW v_DTB AS
SELECT d.maHS, p.maHK,
  CAST(ROUND(CAST(SUM(d.giaTri*d.heSo*m.heSoMon) AS DECIMAL(18,6)) / CAST(SUM(d.heSo*m.heSoMon) AS DECIMAL(18,6)), 1) AS DECIMAL(4,1)) AS diemTrungBinh
FROM Diem d
JOIN BangDiem b ON b.maBD=d.maBD AND b.trangThai=N'Đã duyệt'
JOIN PhanCong p ON p.maBD=b.maBD
JOIN MonHoc m ON m.maMon=p.maMon
GROUP BY d.maHS, p.maHK;
GO
CREATE VIEW v_KetQuaHK AS
SELECT maHS, maHK, diemTrungBinh,
  CASE WHEN diemTrungBinh>=8 THEN N'Giỏi' WHEN diemTrungBinh>=6.5 THEN N'Khá' WHEN diemTrungBinh>=5 THEN N'Trung bình' WHEN diemTrungBinh>=3.5 THEN N'Yếu' ELSE N'Kém' END AS xepLoai
FROM v_DTB;
GO

-- RB11: chỉ tính kết quả khi mọi bảng điểm của lớp trong học kỳ đã duyệt; ĐTB/xếp loại không nhập tay
CREATE TRIGGER tg_kq_ins ON KetQuaHocTap AFTER INSERT AS
BEGIN
  SET NOCOUNT ON;
  IF EXISTS (SELECT 1 FROM inserted i JOIN HocSinh h ON h.maHS=i.maHS
      JOIN PhanCong p ON p.maHK=i.maHK AND p.maLop=h.maLop JOIN BangDiem b ON b.maBD=p.maBD WHERE b.trangThai <> N'Đã duyệt')
  BEGIN ROLLBACK TRANSACTION; THROW 50024, N'Còn bảng điểm của lớp chưa được duyệt', 1; END;
  IF EXISTS (SELECT 1 FROM inserted i WHERE NOT EXISTS(
      SELECT 1 FROM v_KetQuaHK v WHERE v.maHS=i.maHS AND v.maHK=i.maHK AND v.diemTrungBinh=i.diemTrungBinh AND v.xepLoai=i.xepLoai))
  BEGIN ROLLBACK TRANSACTION; THROW 50025, N'ĐTB hoặc xếp loại không đúng quy định (không được nhập tay)', 1; END;
END;
GO

-- RB10: liệt kê vi phạm (học sinh chưa có phụ huynh, phụ huynh chưa liên kết học sinh)
CREATE VIEW v_RB10_ViPham AS
SELECT N'HS' AS loai, maHS AS ma FROM HocSinh WHERE maHS NOT IN (SELECT maHS FROM HocSinh_PhuHuynh)
UNION ALL SELECT N'PH', maPH FROM PhuHuynh WHERE maPH NOT IN (SELECT maPH FROM HocSinh_PhuHuynh);
GO

-- Dữ liệu khởi tạo
INSERT INTO TaiKhoan(tenDangNhap,matKhau,vaiTro) VALUES (N'admin',N'admin123',N'Quản trị'),(N'bgh',N'bgh123',N'Ban giám hiệu');
INSERT INTO NamHoc VALUES (N'NH2627',N'2026 - 2027','2026-09-05','2027-05-25');
INSERT INTO HocKy VALUES (N'HK1',N'Học kỳ 1','2026-09-05','2026-12-25',N'NH2627'),(N'HK2',N'Học kỳ 2','2027-01-05','2027-05-25',N'NH2627');
INSERT INTO MonHoc VALUES (N'toan',N'Toán',4,1),(N'van',N'Ngữ văn',4,1),(N'anh',N'Tiếng Anh',3,1),(N'ly',N'Vật lí',2,1),(N'hoa',N'Hóa học',2,1),
 (N'sinh',N'Sinh học',2,1),(N'su',N'Lịch sử',2,1),(N'dia',N'Địa lí',2,1),(N'gdcd',N'GDCD',1,1),(N'tin',N'Tin học',2,1);
INSERT INTO LopHoc(maLop,tenLop,khoi) VALUES (N'10-1',N'10-1',10),(N'10-2',N'10-2',10),(N'11-1',N'11-1',11),(N'12-1',N'12-1',12);
GO