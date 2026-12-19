# THPT Hàn Thuyên – Quản lý kết quả học tập

Web app quản lý điểm: giáo viên nhập điểm, Ban giám hiệu duyệt, học sinh xem kết quả.
Dữ liệu lưu trong SQL Server; backend dùng FastAPI, giao diện là HTML/CSS/JavaScript thuần.

---

## 1. Môi trường sử dụng

| Thành phần | Yêu cầu / phiên bản | Dùng để làm gì |
|---|---|---|
| Hệ điều hành | Windows 10/11 | Chạy SQL Server và Python |
| Cơ sở dữ liệu | SQL Server Express, instance `SQLEXPRESS` | Lưu toàn bộ dữ liệu |
| Công cụ quản lý CSDL | SSMS (bản mới nhất) | Chạy file `database.sql` |
| Driver kết nối | Microsoft ODBC Driver 18 for SQL Server | Cho Python kết nối SQL Server |
| Python | 3.9 trở lên | Chạy backend |
| Thư viện Python | `pyodbc`<br>`fastapi`<br>`uvicorn` (trong `requirements.txt`) | `pyodbc`: kết nối CSDL<br>`fastapi`: xây dựng API<br>`uvicorn`: chạy máy chủ web |
| Trình duyệt | Chrome, Edge hoặc Firefox bản mới | Giao diện người dùng |
| Ngôn ngữ | Python, T-SQL, JavaScript/HTML/CSS | Backend, CSDL, giao diện |

---

## 2. Cấu trúc file

```
thư-mục-dự-án/
├── server.py          Backend: nhận yêu cầu, kiểm tra quyền, đọc/ghi SQL Server
├── database.sql       Tạo database QLKQ_HanThuyen, các bảng, view, trigger (chạy một lần)
├── index.html         Khung trang: màn hình đăng nhập và thanh menu
├── index.js           Logic giao diện: bấm nút nào thì gọi API nào, tính điểm hiển thị
├── index.css          Màu sắc, bố cục
├── requirements.txt   Danh sách thư viện Python
├── seed_mo_phong.py   Tạo dữ liệu mô phỏng: giáo viên, học sinh, phân công, điểm. Tùy chọn, chạy sau database.sql
└── README.md          Tài liệu này
```

**Lưu ý tên file:** tên phải đúng như trên. Khi tải về, trình duyệt có thể thêm đuôi như `index_1.js` hoặc đặt tên có mã ngẫu nhiên. Hãy đổi lại đúng tên gốc, vì `server.py` tìm file theo tên gốc. Nếu sai tên, trang sẽ trắng.

---

## 3. Luồng hoạt động (pipeline)

### 3.1 Khi mở ứng dụng

```
Trình duyệt ──GET /─────────────▶ server.py ──▶ trả index.html
            ──GET /index.js────▶ server.py ──▶ trả index.js
            ──GET /index.css───▶ server.py ──▶ trả index.css
```

### 3.2 Khi đăng nhập

```
Trình duyệt ──POST /api/login (tên + mật khẩu)──▶ server.py
                                                    │ kiểm tra trong bảng TaiKhoan
                                                    ▼
                                                 SQL Server
            ◀── token ──────────────────────────── server.py
```

- Token được lưu trong trình duyệt. Mọi yêu cầu sau đó gửi kèm token, server dùng token để biết người dùng là ai và được làm gì.
- Phiên hết hạn sau 8 giờ không thao tác; mỗi thao tác gia hạn thêm.
- Đăng nhập sai 5 lần trong 15 phút sẽ bị tạm khóa tài khoản đó 15 phút.

### 3.3 Khi làm việc (ví dụ giáo viên nhập điểm)

```
1. Giáo viên nhập điểm, bấm "Chốt & gửi BGH duyệt"
        │
        ▼
2. index.js gọi POST /api/act/save_scores
        │
        ▼
3. server.py kiểm tra quyền, kiểm tra điểm hợp lệ, kiểm tra đủ điểm
        │
        ▼
4. SQL Server lưu điểm; trigger ghi lịch sử nếu cần; bảng chuyển sang "Đã gửi"
        │
        ▼
5. index.js tải lại dữ liệu từ GET /api/data và vẽ lại màn hình
```

Mọi thao tác ghi (thêm, sửa, xóa, duyệt) đi theo đúng cách này. Các API còn lại: `POST /api/logout`, `POST /api/act/{tên thao tác}`.

### 3.4 Vòng đời một bảng điểm

```
Nháp ──(giáo viên chốt)──▶ Đã gửi ──(BGH duyệt)──▶ Đã duyệt ──▶ Học sinh xem được
                             │
                             └──(BGH từ chối, ghi lý do)──▶ Từ chối ──▶ giáo viên sửa lại
```

Điểm đã duyệt muốn sửa thì giáo viên phải nhập lý do. Bảng điểm quay về "Đã gửi" để BGH duyệt lại.

### 3.5 Vai trò

| Vai trò | Có thể làm |
|---|---|
| Học sinh | Xem điểm đã duyệt của mình |
| Giáo viên | Nhập và chốt điểm môn mình dạy; sửa điểm đã duyệt (có lý do) |
| Ban giám hiệu | Duyệt hoặc từ chối bảng điểm |
| Quản trị | Quản lý tài khoản, học sinh, lớp, môn, phân công, năm học |

Server kiểm tra quyền ở phía backend, nên dù giao diện bị sửa thì người không có quyền vẫn không thao tác được.

### 3.6 Nâng cấp từ bản cũ: DROP database rồi tạo lại

Bản hiện tại thêm cột `thuTu` vào bảng `Diem`, và thay đổi một số view, trigger. Bản cũ không chạy được với các thay đổi này, nên khi đã có database từ bản cũ, phải xóa rồi tạo lại:

1. Mở SSMS, kết nối `localhost\SQLEXPRESS`.
2. Chạy lệnh sau để xóa database cũ:

```sql
USE master;
DROP DATABASE QLKQ_HanThuyen;
```

3. Mở file `database.sql`, bấm **F5** để tạo lại database và dữ liệu mẫu.

**Cảnh báo:** `DROP DATABASE` xóa toàn bộ dữ liệu cũ (học sinh, điểm, tài khoản). Chỉ làm khi chưa có dữ liệu thật, hoặc đã sao lưu. Nếu database chưa tồn tại (cài mới), bỏ qua bước này và chỉ chạy `database.sql`.

---

## 4. Hướng dẫn cài đặt trước khi chạy

Làm một lần trên mỗi máy.

**Bước 1. Kiểm tra SQL Server đang chạy**

1. Nhấn `Win + R`, gõ `services.msc`, nhấn Enter.
2. Tìm dòng **SQL Server (SQLEXPRESS)**.
3. Cột **Status** phải ghi **Running**. Nếu trống, bấm chuột phải → **Start**.

Nếu không có dòng này, cài SQL Server Express trước. Tên instance phải là `SQLEXPRESS`; nếu khác, xem phần ghi chú trong bước 5.

**Bước 2. Cài Microsoft ODBC Driver 18 for SQL Server**

Tải từ trang chính thức của Microsoft và cài đặt. Nếu thiếu driver, chương trình báo `Data source name not found`.

**Bước 3. Cài Python 3.9 trở lên**

Mở PowerShell, kiểm tra:

```powershell
python --version
```

**Bước 4. Cài thư viện Python**

Mở PowerShell trong thư mục dự án (chuột phải vào thư mục → *Open in Terminal*), chạy:

```powershell
pip install -r requirements.txt
```

**Bước 5. Tạo database**

1. Mở SSMS, kết nối `localhost\SQLEXPRESS`.
2. Mở file `database.sql`, bấm **F5**.
3. Nếu đã có database từ bản cũ, làm theo mục **3.6** trước.

Không cần cấp quyền truy cập cho tài khoản Windows, vì kết nối dùng tài khoản Windows đang đăng nhập trên máy.

---

## 5. Hướng dẫn chạy

Mỗi lần dùng, mở PowerShell trong thư mục dự án và chạy lần lượt:

```powershell
$env:QLKQ_CONN = "DRIVER={ODBC Driver 18 for SQL Server};SERVER=localhost\SQLEXPRESS;DATABASE=QLKQ_HanThuyen;Trusted_Connection=yes;TrustServerCertificate=yes"
uvicorn server:app --reload
```

Sau đó mở trình duyệt vào **http://localhost:8000** và đăng nhập.

- Giữ nguyên cửa sổ PowerShell khi đang dùng. Đóng nó thì phải chạy lại hai lệnh trên.
- Nếu cổng 8000 bị chiếm, chạy `uvicorn server:app --port 8001` rồi mở `http://localhost:8001`.

### 5.1 Tài khoản mẫu

| Tài khoản | Mật khẩu | Vai trò |
|---|---|---|
| `admin` | `admin123` | Quản trị: thêm giáo viên, học sinh, lớp, môn, phân công |
| `bgh` | `bgh123` | Ban giám hiệu: duyệt điểm |
| Mã học sinh (VD `C101`) | `123` | Học sinh: xem điểm đã duyệt |
| Mã giáo viên (VD `gv01`) | `123` | Giáo viên: nhập điểm |

Tài khoản tạo mới có mật khẩu mặc định `123`. Nên đổi mật khẩu sau khi đăng nhập (nút **Đổi mật khẩu** trên thanh trên cùng).

### 5.2 Dữ liệu mô phỏng (tùy chọn)

Để có sẵn dữ liệu thử nghiệm, sau khi chạy `database.sql` và máy chủ đang chạy, mở PowerShell khác trong thư mục dự án và chạy:

```powershell
python seed_mo_phong.py
```

Lớp (10-1, 10-2, 11-1) và môn học lấy từ `database.sql`. Script tạo 9 giáo viên, 90 học sinh, 48 phân công và 48 bảng điểm. Trong số bảng điểm, 40 bảng được Ban giám hiệu duyệt, 3 bảng bị từ chối, và 5 bảng đang ở trạng thái chờ duyệt. Script đi qua cùng các thao tác như khi dùng tay, nên mọi quy tắc kiểm tra vẫn được áp dụng.

Chạy script **chỉ một lần** trên một database mới. Muốn chạy lại, làm lại từ mục 3.6 (xóa database rồi chạy `database.sql`).

### 5.3 Thứ tự làm việc lần đầu

1. Đăng nhập `admin`, thêm giáo viên, học sinh, phân công giảng dạy và giáo viên chủ nhiệm.
2. Đăng nhập tài khoản giáo viên, nhập điểm, bấm **Chốt & gửi BGH duyệt**.
3. Đăng nhập `bgh`, vào **Duyệt điểm** và duyệt.
4. Đăng nhập tài khoản học sinh để xem kết quả.

---

## Phụ lục A. Quy tắc tính điểm

Đặc tả không quy định trọng số. Các giá trị dưới đây là **mặc định đã chọn**, nằm trong `RULES["cols"]` của `server.py`. Muốn đổi thì sửa ở đó; giao diện tự cập nhật. Điểm đã nhập giữ hệ số cũ, nên đổi trọng số nên làm trước khi nhập điểm.

| Cột điểm | Số ô | Hệ số mỗi ô |
|---|---|---|
| TX1, TX2, TX3 (loại Miệng) | 3 | 1 |
| Giữa kỳ | 1 | 2 |
| Cuối kỳ | 1 | 3 |

- **Đủ điểm của một môn** trong một học kỳ: đã nhập đủ mọi ô ở bảng trên. Chưa đủ thì chỉ được **Lưu điểm** tạm, không được **Chốt & gửi**. BGH cũng không duyệt được bảng điểm còn thiếu.
- **ĐTB môn** = Σ(điểm × hệ số) / Σ(hệ số) trên mọi ô; tổng hệ số là 8 (3 × 1 + 2 + 3). Làm tròn 0.1 chỉ ở kết quả cuối.
- **ĐTB học kỳ** = Σ(ĐTB môn × hệ số môn) / Σ(hệ số môn), trên các môn lớp học trong học kỳ đó (theo phân công). Làm tròn 0.1 ở kết quả cuối.
- **Xếp loại:** từ 8.0 Giỏi; từ 6.5 Khá; từ 5.0 Trung bình; từ 3.5 Yếu; dưới 3.5 Kém.
- **Cả năm** = (HK1 × 1 + HK2 × 2) / 3, tính trên từng môn. Chỉ hiển thị khi cả hai học kỳ đã duyệt.
- **Kết quả học tập** (bảng `KetQuaHocTap`) chỉ được ghi khi mọi bảng điểm của lớp trong học kỳ đã duyệt. Khi có bảng điểm bị sửa hoặc chưa duyệt, kết quả của học sinh trong lớp đó bị xóa và tính lại sau khi duyệt.
- Học sinh chuyển lớp hoặc nghỉ học **giữ nguyên** kết quả đã có.

## Phụ lục B. Lỗi thường gặp

| Thông báo | Nguyên nhân | Cách sửa |
|---|---|---|
| `Server is not found or not accessible` | Sai tên server hoặc SQL Server chưa chạy | Kiểm tra `SQL Server (SQLEXPRESS)` đang Running (mục 4, bước 1). Kiểm tra lại dòng `SERVER=` trong lệnh ở mục 5 |
| `Login failed for user '...'` | Tài khoản Windows đang đăng nhập không có quyền trên SQL Server | Dùng tài khoản Windows đã cài SQL Server, hoặc nhờ người cài cấp quyền |
| `Cannot open database "QLKQ_HanThuyen"` | Chưa chạy `database.sql` | Chạy lại file đó trong SSMS (mục 4, bước 5) |
| `Data source name not found` | Chưa cài ODBC Driver 18 | Cài driver (mục 4, bước 2) |
| Đăng nhập báo "Lỗi máy chủ (500)" | Lỗi kết nối database | Xem thông báo trong cửa sổ PowerShell đang chạy `uvicorn` |
| `Lỗi ở /api/act/add_assign: 400 Lớp–môn này đã được phân công...` khi chạy `seed_mo_phong.py` | Đã chạy script trên database có dữ liệu | Làm lại từ mục 3.6, rồi chạy script một lần |
| `Lỗi ở /api/login: 401` khi chạy `seed_mo_phong.py` | Máy chủ chưa chạy, hoặc tài khoản `admin`/`bgh` đã đổi mật khẩu | Chạy `uvicorn` trước; nếu đã đổi mật khẩu, sửa lại tài khoản trong script |
| Trang trắng, không hiện giao diện | Sai tên file giao diện | Đổi lại thành `index.html`, `index.js`, `index.css` (mục 2) |
| Lỗi cột `thuTu` hoặc view/trigger khi lưu điểm | Database còn từ bản cũ | Làm theo mục 3.6 |
| `Chưa nhập đầy đủ điểm cho N học sinh` | Chốt điểm khi còn ô trống | Nhập đủ mọi ô điểm, hoặc bấm **Lưu điểm** để lưu tạm |
| `Đăng nhập sai quá nhiều lần` (429) | Sai mật khẩu 5 lần | Chờ 15 phút rồi thử lại |
| Cổng 8000 bị chiếm | Có chương trình khác dùng cổng đó | Chạy `uvicorn server:app --port 8001` rồi mở `localhost:8001` |