"""
Tạo dữ liệu mô phỏng cho hệ thống quản lý kết quả học tập.

Chạy sau khi đã:
  1. Chạy database.sql trong SSMS (F5).
  2. Khởi động máy chủ: uvicorn server:app --port 8000

Cách chạy (PowerShell, trong thư mục dự án):
  python seed_mo_phong.py

Script gọi chính các thao tác của ứng dụng qua API, nên mọi dữ liệu đều
đi qua cùng quy tắc kiểm tra như khi nhập bằng tay. Chạy lại trên cơ sở dữ
liệu đã có dữ liệu sẽ báo lỗi ở bước đầu tiên (lớp, môn đã tồn tại), nên
hãy DROP và tạo lại database trước khi chạy lại.

Số lượng tạo ra (khớp Bảng 4.1 của báo cáo):
  - 3 lớp: 10-1, 10-2, 11-1
  - 8 môn học
  - 9 giáo viên (gv01 đến gv08 dạy 8 môn, gv09 làm chủ nhiệm)
  - 90 học sinh (30 em mỗi lớp)
  - 48 phân công giảng dạy (8 môn x 3 lớp x 2 học kỳ)
  - 48 bảng điểm: 40 đã duyệt, 8 chưa duyệt (5 đang chờ duyệt, 3 bị từ chối)
  - 7.200 ô điểm (48 bảng x 30 học sinh x 5 ô)
"""
import json
import random
import sys
import urllib.error
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000"
random.seed(2026)

CLASSES = [("10-1", 10, 1), ("10-2", 10, 2), ("11-1", 11, 1)]
SUBJECTS = ["toan", "van", "anh", "ly", "hoa", "sinh", "su", "dia"]
TEACHER_NAMES = [
    "Nguyễn Thị Lan", "Trần Văn Hùng", "Lê Thị Mai", "Phạm Quốc Bảo",
    "Hoàng Thị Thu", "Vũ Đình Khang", "Đặng Thị Hạnh", "Bùi Minh Tuấn",
    "Đỗ Thị Ngọc",
]
HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Đặng", "Bùi"]
DEM = ["Văn", "Thị", "Minh", "Quốc", "Ngọc", "Gia", "Đức", "Thanh"]
TEN_NAM = ["Anh", "Bảo", "Đạt", "Hải", "Khang", "Long", "Minh", "Nam", "Phúc", "Quang"]
TEN_NU = ["An", "Chi", "Hà", "Hương", "Linh", "Mai", "Ngân", "Phương", "Thảo", "Trang"]


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"}
    if token:
        headers["x-token"] = token
    req = urllib.request.Request(BASE + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req) as resp:
            raw = resp.read()
            return json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Lỗi ở {path}: {e.code} {e.read().decode('utf-8', 'replace')}")


def login(user, password):
    return call("POST", "/api/login", {"username": user, "password": password})["token"]


def act(token, name, body):
    return call("POST", f"/api/act/{name}", body, token)


def score_cells():
    """Ba ô TX, một ô giữa kỳ, một ô cuối kỳ: giá trị ngẫu nhiên 1.0 đến 10.0."""
    def one():
        return round(min(10.0, max(1.0, random.gauss(6.8, 1.5))), 1)
    return {"tx": [one(), one(), one()], "gk": [one()], "ck": [one()]}


def main():
    admin = login("admin", "admin123")
    bgh = login("bgh", "bgh123")

    print("1. Tạo 9 giáo viên")
    for name in TEACHER_NAMES:
        act(admin, "add_teacher", {"name": name})
    teacher_ids = [f"gv{i:02d}" for i in range(1, 10)]

    print("2. Phân công 8 môn cho gv01 đến gv08 (3 lớp, 2 học kỳ)")
    for i, sub in enumerate(SUBJECTS):
        for cid, _, _ in CLASSES:
            for hk in (1, 2):
                act(admin, "add_assign", {"teacher": teacher_ids[i], "sub": sub, "cid": cid, "hk": hk})

    print("3. Gán giáo viên chủ nhiệm: gv09 cho 10-1, gv01 cho 10-2, gv02 cho 11-1")
    act(admin, "set_gvcn", {"cid": "10-1", "gv": "gv09"})
    act(admin, "set_gvcn", {"cid": "10-2", "gv": "gv01"})
    act(admin, "set_gvcn", {"cid": "11-1", "gv": "gv02"})

    print("4. Thêm 30 học sinh cho mỗi lớp")
    for cid, grade, _ in CLASSES:
        birth_year = 2026 - (15 if grade == 10 else 16)
        for k in range(30):
            gender = "Nam" if k % 2 == 0 else "Nữ"
            ten = random.choice(TEN_NAM if gender == "Nam" else TEN_NU)
            name = f"{random.choice(HO)} {random.choice(DEM)} {ten}"
            dob = f"{birth_year}-{random.randint(1, 12):02d}-{random.randint(1, 28):02d}"
            act(admin, "student_save", {"name": name, "dob": dob, "gender": gender, "classId": cid})

    data = call("GET", "/api/data", None, admin)
    students_by_class = {}
    for st in data["students"]:
        if st["trangThai"] == "Đang học":
            students_by_class.setdefault(st["classId"], []).append(st["id"])

    print("5. Nhập điểm và chốt gửi 48 bảng điểm")
    for i, sub in enumerate(SUBJECTS):
        gv = login(teacher_ids[i], "123")
        for cid, _, _ in CLASSES:
            for hk in (1, 2):
                rows = {sid: score_cells() for sid in students_by_class[cid]}
                act(gv, "save_scores", {"cid": cid, "sub": sub, "hk": hk, "rows": rows, "submit": True})

    print("6. Ban giám hiệu duyệt 40 bảng, từ chối 3 bảng, để 5 bảng ở trạng thái Đã gửi")
    pending_hk2_111 = SUBJECTS[:5]          # 5 bảng HK2 lớp 11-1 để chờ duyệt
    rejected_hk2_102 = SUBJECTS[:3]         # 3 bảng HK2 lớp 10-2 bị từ chối
    approved = 0
    rejected = 0
    for sub in SUBJECTS:
        for cid, _, _ in CLASSES:
            for hk in (1, 2):
                if cid == "11-1" and hk == 2 and sub in pending_hk2_111:
                    continue
                if cid == "10-2" and hk == 2 and sub in rejected_hk2_102:
                    act(bgh, "reject", {"cid": cid, "sub": sub, "hk": hk,
                                        "reason": "Kiểm tra lại điểm cuối kỳ của một số học sinh"})
                    rejected += 1
                else:
                    act(bgh, "approve", {"cid": cid, "sub": sub, "hk": hk})
                    approved += 1

    print(f"Xong: {approved} bảng đã duyệt, {rejected} bảng bị từ chối, "
          f"{len(pending_hk2_111)} bảng đang chờ duyệt.")


if __name__ == "__main__":
    main()