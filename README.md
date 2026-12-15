# THPT Hàn Thuyên – Quản lý kết quả học tập

Web app quản lý điểm: giáo viên nhập điểm, Ban giám hiệu duyệt, học sinh xem kết quả.
Dữ liệu lưu trong SQL Server, backend dùng FastAPI.

## Cấu trúc file

```
thư-mục-dự-án/
├── server.py          Bộ não: nhận yêu cầu từ trình duyệt, kiểm tra quyền, đọc/ghi SQL Server
├── database.sql       Tạo database QLKQ_HanThuyen và các bảng (chạy một lần)
├── index.html         Khung trang: màn hình đăng nhập và thanh menu
├── index.js           Logic giao diện: bấm nút gì thì gọi API nào
├── index.css          Màu sắc, bố cục
├── requirements.txt   Thư viện Python cần cài
└── README.md          Tài liệu này
```

Tên file phải đúng như trên. Nếu tải về có thêm `_1` (ví dụ `index_1.js`), hãy đổi lại tên, vì `server.py` tìm đúng tên gốc.

## Luồng hoạt động

**Khi mở ứng dụng:**

```
Trình duyệt ──GET /──────────▶ server.py ──▶ trả index.html
            ──GET /index.js──▶ server.py ──▶ trả index.js
            ──GET /index.css─▶ server.py ──▶ trả index.css
```

**Khi đăng nhập:**

```
Trình duyệt ──POST /api/login (tên + mật khẩu)──▶ server.py
                                                    │ kiểm tra trong bảng TaiKhoan
                                                    ▼
                                                 SQL Server
            ◀── token ──────────────────────────── server.py
```

Token được lưu trong trình duyệt. Mọi yêu cầu sau đó đều gửi kèm token, server dùng token để biết bạn là ai và được làm gì.

**Khi làm việc (ví dụ giáo viên nhập điểm):**

```
1. Giáo viên nhập điểm, bấm "Chốt & gửi BGH duyệt"
        │
        ▼
2. index.js gọi POST /api/act/save_scores
        │
        ▼
3. server.py kiểm tra: đúng là giáo viên được phân công không? Điểm có hợp lệ không?
        │
        ▼
4. SQL Server lưu điểm, bảng điểm chuyển sang "Đã gửi"
        │
        ▼
5. index.js tải lại dữ liệu mới từ GET /api/data và vẽ lại màn hình
```

Mỗi thao tác ghi (thêm, sửa, xóa, duyệt) đều đi theo đúng cách này.

**Vòng đời một bảng điểm:**

```
Nháp  ──(giáo viên chốt)──▶  Đã gửi  ──(BGH duyệt)──▶  Đã duyệt  ──▶  Học sinh xem được
                               │
                               └──(BGH từ chối, ghi lý do)──▶  Từ chối  ──▶  giáo viên sửa lại
```

Điểm đã duyệt muốn sửa thì giáo viên phải nhập lý do. Bảng điểm quay về "Đã gửi" để BGH duyệt lại.

**Ai làm được gì:**

| Vai trò | Có thể làm |
|---|---|
| Học sinh | Xem điểm đã duyệt của mình |
| Giáo viên | Nhập và chốt điểm môn mình dạy, sửa điểm đã duyệt (có lý do) |
| Ban giám hiệu | Duyệt hoặc từ chối bảng điểm |
| Quản trị | Quản lý tài khoản, học sinh, lớp, môn, phân công, năm học |

Server kiểm tra quyền ở phía backend, nên dù giao diện có bị sửa thì người không có quyền vẫn không thao tác được.

## Quy tắc tính điểm

Đặc tả không quy định trọng số. Các giá trị dưới đây là **mặc định đã chọn**, nằm trong `RULES["cols"]` của `server.py`. Muốn đổi thì sửa ở đó, giao diện tự cập nhật theo. Điểm đã nhập giữ hệ số cũ, nên đổi trọng số nên làm trước khi nhập điểm.

| Cột điểm | Số ô | Hệ số mỗi ô |
|---|---|---|
| Miệng | 3 | 1 |
| 15 phút | 2 | 1 |
| 1 tiết | 1 | 2 |
| Giữa kỳ | 1 | 2 |
| Cuối kỳ | 1 | 3 |

- **Đủ điểm của một môn** trong một học kỳ: đã nhập đủ mọi ô ở bảng trên. Chưa đủ thì giáo viên chỉ được **Lưu điểm** tạm, không được **Chốt & gửi**. Ban giám hiệu cũng không duyệt được bảng điểm còn thiếu.
- **ĐTB môn** = Σ(điểm × hệ số) / Σ(hệ số) trên mọi ô, tổng hệ số là 12. Làm tròn 0.1 chỉ ở kết quả cuối.
- **ĐTB học kỳ** = Σ(ĐTB môn × hệ số môn) / Σ(hệ số môn), trên các môn **lớp học trong học kỳ đó** (theo phân công). Làm tròn 0.1 ở kết quả cuối.
- **Xếp loại**: từ 8.0 Giỏi, từ 6.5 Khá, từ 5.0 Trung bình, từ 3.5 Yếu, dưới 3.5 Kém.
- **Cả năm** = (HK1 × 1 + HK2 × 2) / 3, tính trên từng môn. Chỉ hiển thị khi cả hai học kỳ đã duyệt.
- **Kết quả học tập** (bảng `KetQuaHocTap`) chỉ được ghi khi mọi bảng điểm của lớp trong học kỳ đã duyệt. Khi có bảng điểm bị sửa hoặc chưa duyệt, kết quả của học sinh trong lớp đó bị xóa và tính lại sau khi duyệt.
- Học sinh chuyển lớp hoặc nghỉ học **giữ nguyên** kết quả đã có.

## Phiên đăng nhập

- Phiên hết hạn sau 8 giờ không thao tác. Mỗi thao tác gia hạn thêm.
- Đăng nhập sai 5 lần trong 15 phút sẽ bị tạm khóa đăng nhập tài khoản đó 15 phút.

## Yêu cầu

- Windows 10/11
- SQL Server Express (instance tên `SQLEXPRESS`) và SSMS
- Microsoft ODBC Driver 18 for SQL Server
- Python 3.9 trở lên

## Cài đặt (làm một lần)

**1. Kiểm tra SQL Server đang chạy**

Nhấn `Win + R`, gõ `services.msc`, tìm **SQL Server (SQLEXPRESS)**. Trạng thái phải là **Running**.

**2. Cài thư viện Python**

Mở PowerShell trong thư mục dự án, chạy:

```powershell
pip install -r requirements.txt
```

**3. Tạo database**

Mở `database.sql` trong SSMS, bấm **F5**.

Lưu ý khi nâng cấp từ bản cũ: bản này thêm cột `thuTu` vào bảng `Diem` và đổi một số view, trigger. Cách đơn giản nhất là xóa database cũ rồi chạy lại file: `DROP DATABASE QLKQ_HanThuyen;` rồi F5 `database.sql`. Cách này xóa toàn bộ dữ liệu cũ, nên chỉ dùng khi chưa có dữ liệu thật.

**4. Cho phép tài khoản Windows của bạn truy cập SQL Server**

Trong PowerShell, chạy `whoami` để xem tên tài khoản (dạng `MAY\TenBan`). Sau đó trong SSMS chạy (thay `MAY\TenBan` bằng tên vừa xem):

```sql
USE master;
CREATE LOGIN [MAY\TenBan] FROM WINDOWS;
USE QLKQ_HanThuyen;
CREATE USER [MAY\TenBan] FOR LOGIN [MAY\TenBan];
ALTER ROLE db_owner ADD MEMBER [MAY\TenBan];
```

Nếu báo "already exists" ở dòng `CREATE LOGIN`, bỏ qua dòng đó.

## Chạy ứng dụng (mỗi lần)

Mở PowerShell trong thư mục dự án và chạy lần lượt:

```powershell
$env:QLKQ_CONN = "DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost\SQLEXPRESS;DATABASE=QLKQ_HanThuyen;Trusted_Connection=yes;TrustServerCertificate=yes"
uvicorn server:app --reload
```

Sau đó mở trình duyệt vào **http://localhost:8000** và đăng nhập.

Lưu ý: giữ nguyên cửa sổ PowerShell đó khi dùng. Đóng nó thì phải chạy lại hai lệnh trên.

## Tài khoản

| Tài khoản | Mật khẩu | Vai trò |
|---|---|---|
| `admin` | `admin123` | Quản trị: thêm giáo viên, học sinh, lớp, môn, phân công |
| `bgh` | `bgh123` | Ban giám hiệu: duyệt điểm |
| Mã học sinh (VD `C101`) | `123` | Học sinh: xem điểm đã duyệt |
| Mã giáo viên (VD `gv01`) | `123` | Giáo viên: nhập điểm |

Tài khoản tạo mới có mật khẩu mặc định `123`. Nên đổi mật khẩu trước khi dùng thật.

## Thứ tự làm việc lần đầu

1. Đăng nhập `admin`, thêm giáo viên, học sinh, phân công giảng dạy và giáo viên chủ nhiệm.
2. Đăng nhập tài khoản giáo viên, nhập điểm, bấm **Chốt & gửi BGH duyệt**.
3. Đăng nhập `bgh`, vào **Duyệt điểm** và duyệt.
4. Đăng nhập tài khoản học sinh để xem kết quả.

## Lỗi thường gặp

| Thông báo | Nguyên nhân | Cách sửa |
|---|---|---|
| `Server is not found or not accessible` | Sai tên server hoặc SQL Server chưa chạy | Kiểm tra `SQLEXPRESS` đang Running. Dùng đúng `localhost\SQLEXPRESS` |
| `Login failed for user 'MAY\...'` | Tài khoản Windows chưa được cấp quyền | Làm lại mục 4 trong phần Cài đặt |
| `Cannot open database "QLKQ_HanThuyen"` | Chưa chạy `database.sql` | Chạy lại file đó trong SSMS |
| `Data source name not found` | Chưa cài ODBC Driver 18 | Cài driver từ trang của Microsoft |
| Đăng nhập báo "Lỗi máy chủ (500)" | Lỗi kết nối database | Xem thông báo trong cửa sổ PowerShell đang chạy `uvicorn` |
| Trang trắng, không hiện giao diện | Sai tên file giao diện | Đổi lại thành `index.html`, `index.js`, `index.css` |
| `Chưa nhập đầy đủ điểm cho N học sinh` | Chốt điểm khi còn ô trống | Nhập đủ mọi ô điểm (xem bảng trong mục Quy tắc tính điểm) hoặc bấm Lưu điểm để lưu tạm |
| `Đăng nhập sai quá nhiều lần` (429) | Sai mật khẩu 5 lần | Chờ 15 phút rồi thử lại |
| Cổng 8000 bị chiếm | Có chương trình khác dùng cổng đó | Chạy `uvicorn server:app --port 8001` rồi mở `localhost:8001` |