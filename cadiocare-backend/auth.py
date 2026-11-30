from datetime import datetime, timedelta, timezone
from typing import Any, Optional
import bcrypt
from jose import jwt
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

# Cấu hình bảo mật JWT Token
SECRET_KEY = "cadiocare_secret_key_secure_2026"
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 480


def get_password_hash(password: str) -> str:
    """Mã hóa mật khẩu an toàn trực tiếp bằng thư viện bcrypt chuẩn."""
    if len(password.encode("utf-8")) > 72:
        password = password[:72]
    salt = bcrypt.gensalt()
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Kiểm tra khớp mật khẩu (hỗ trợ cả hash bcrypt và chuỗi thường dự phòng)."""
    if not hashed_password:
        return False
    try:
        if len(plain_password.encode("utf-8")) > 72:
            plain_password = plain_password[:72]
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except Exception:
        return plain_password == hashed_password


def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def find_user_by_identifier(db: Session, user_model: Any, identifier: str) -> Optional[Any]:
    """Tìm người dùng theo username, email hoặc patient_code (nếu model có cột này)."""
    clean_id = (identifier or "").strip()
    if not clean_id:
        return None
    lower_id = clean_id.lower()

    filters = [
        func.lower(user_model.username) == lower_id,
        func.lower(user_model.email) == lower_id,
    ]
    if hasattr(user_model, "patient_code"):
        filters.append(func.lower(user_model.patient_code) == lower_id)

    return db.query(user_model).filter(or_(*filters)).first()


def authenticate_user_login(
    db: Session,
    user_model: Any,
    identifier: str,
    password: str,
) -> dict:
    """
    Xác thực đăng nhập từ database chung:
    - Trả về dict lỗi (status_code, detail) nếu sai thông tin, chờ duyệt hoặc bị khóa.
    - Trả về dict thông tin đăng nhập + access_token nếu hợp lệ.
    """
    user = find_user_by_identifier(db, user_model, identifier)
    if not user:
        return {
            "ok": False,
            "status_code": 401,
            "detail": "Tên đăng nhập hoặc mật khẩu không chính xác.",
        }

    status_val = str(getattr(user, "status", "") or "").strip()
    if status_val == "Chờ duyệt":
        return {
            "ok": False,
            "status_code": 403,
            "detail": "Tài khoản đang chờ Quản trị viên cấp quyền & kích hoạt.",
        }

    if status_val in ("Bị khóa", "Tạm ngưng") or getattr(user, "is_active", True) is False:
        return {
            "ok": False,
            "status_code": 403,
            "detail": "Tài khoản này đang bị khóa bởi Quản trị viên hệ thống.",
        }

    if not verify_password(password, user.hashed_password):
        return {
            "ok": False,
            "status_code": 401,
            "detail": "Tên đăng nhập hoặc mật khẩu không chính xác.",
        }

    role_upper = str(user.role or "DOCTOR").upper()
    full_name = getattr(user, "full_name", None) or user.username
    department_or_code = getattr(user, "department_or_code", None) or getattr(
        user, "department", None
    )
    patient_code = getattr(user, "patient_code", None)

    token = create_access_token(
        data={
            "sub": user.username,
            "user_id": user.id,
            "role": role_upper,
        }
    )

    return {
        "ok": True,
        "access_token": token,
        "token_type": "bearer",
        "username": user.username,
        "full_name": full_name,
        "email": user.email,
        "role": role_upper,
        "department": department_or_code,
        "departmentOrCode": department_or_code,
        "patient_code": patient_code,
    }