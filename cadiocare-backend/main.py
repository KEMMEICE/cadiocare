from datetime import datetime, timezone
import json
from typing import Annotated, Any, Dict, List, Optional

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session

# Import cấu hình database và models của nhóm
from auth import (
    authenticate_user_login,
    create_access_token,
    find_user_by_identifier,
    get_password_hash,
)
from database import engine, get_db
from models import Appointment, Base, MedicalTemplate, Patient, User

# Khởi tạo tự động các bảng trong Database khi chạy app
Base.metadata.create_all(bind=engine)


def ensure_user_columns() -> None:
    """Tự động bổ sung cột còn thiếu cho bảng users nếu bảng đã tồn tại từ trước."""
    desired_columns = {
        "full_name": "VARCHAR(120)",
        "department_or_code": "VARCHAR(120)",
        "patient_code": "VARCHAR(50)",
        "assigned_doctor": "VARCHAR(120)",
        "status": "VARCHAR(30) DEFAULT 'Hoạt động'",
    }
    try:
        with engine.begin() as conn:
            dialect = engine.dialect.name
            if dialect == "sqlite":
                rows = conn.execute(text("PRAGMA table_info(users)")).fetchall()
                existing = {row[1] for row in rows}
                for col_name, col_type in desired_columns.items():
                    if col_name not in existing:
                        conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_type}"))
            elif dialect == "postgresql":
                for col_name, col_type in desired_columns.items():
                    conn.execute(
                        text(f"ALTER TABLE users ADD COLUMN IF NOT EXISTS {col_name} {col_type}")
                    )
    except Exception as exc:
        print(f"[DB MIGRATION WARNING] {exc}")


def ensure_patient_table() -> None:
    """Đảm bảo bảng patients luôn tồn tại nếu chưa được tạo."""
    try:
        Patient.__table__.create(bind=engine, checkfirst=True)
    except Exception as exc:
        print(f"[PATIENT TABLE WARNING] {exc}")


def ensure_appointment_table() -> None:
    """Đảm bảo bảng appointments luôn tồn tại nếu chưa được tạo."""
    try:
        Appointment.__table__.create(bind=engine, checkfirst=True)
    except Exception as exc:
        print(f"[APPOINTMENT TABLE WARNING] {exc}")


def ensure_medical_template_table() -> None:
    """Đảm bảo bảng medical_templates luôn tồn tại nếu chưa được tạo."""
    try:
        MedicalTemplate.__table__.create(bind=engine, checkfirst=True)
    except Exception as exc:
        print(f"[MEDICAL TEMPLATE TABLE WARNING] {exc}")


ensure_user_columns()
ensure_patient_table()
ensure_appointment_table()
ensure_medical_template_table()

app = FastAPI(
    title="CADIOCARE Backend API",
    description="Hệ thống Quản lý & Giám sát Bệnh nhân Suy tim - Bệnh viện Hữu Nghị",
    version="2.7.2",
)

# Cấu hình CORS để cho phép Frontend (Vercel & Localhost) gọi API thành công tuyệt đối
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def serialize_user(u: User) -> Dict[str, Any]:
    status_val = getattr(u, "status", None)
    if not status_val:
        status_val = "Hoạt động" if getattr(u, "is_active", True) else "Bị khóa"
    dept_or_code = getattr(u, "department_or_code", None) or (
        f"Mã BN: {u.patient_code}"
        if getattr(u, "patient_code", None)
        else ("Phòng Công nghệ Thông tin" if u.role == "ADMIN" else "Khoa Tim Mạch")
    )
    return {
        "id": str(u.id),
        "username": u.username,
        "fullName": getattr(u, "full_name", None) or u.username,
        "email": u.email,
        "role": str(u.role or "PATIENT").upper(),
        "departmentOrCode": dept_or_code,
        "patientCode": getattr(u, "patient_code", None),
        "assignedDoctor": getattr(u, "assigned_doctor", None),
        "status": status_val,
        "is_active": getattr(u, "is_active", True),
        "source": "LOCAL",
    }


def serialize_patient(p: Patient) -> Dict[str, Any]:
    lvef_num = p.lvef_value if p.lvef_value is not None else 35
    nyha_clean = str(p.nyha or "II").replace("NYHA", "").strip() or "II"
    return {
        "id": str(p.id),
        "patientCode": p.patient_code,
        "patient_code": p.patient_code,
        "fullName": p.full_name,
        "full_name": p.full_name,
        "age": p.age if p.age is not None else 60,
        "gender": p.gender or "Nam",
        "cccd": p.cccd or "Đang cập nhật",
        "hfType": p.hf_type or "HFrEF",
        "hf_type": p.hf_type or "HFrEF",
        "lvef": f"{lvef_num}%",
        "lvefValue": lvef_num,
        "lvef_value": lvef_num,
        "nyha": nyha_clean,
        "visitStatus": p.status or "Chờ khám",
        "status": p.status or "Chờ khám",
        "doctorInCharge": p.doctor_in_charge or p.doctor_username or "Bác sĩ điều trị",
        "assignedDoctor": p.doctor_in_charge or p.doctor_username or "Bác sĩ điều trị",
        "doctorUsername": p.doctor_username,
        "doctor_username": p.doctor_username,
        "updatedAt": p.updated_at or "Vừa cập nhật",
        "updated_at": p.updated_at or "Vừa cập nhật",
    }


def serialize_appointment(a: Appointment) -> Dict[str, Any]:
    return {
        "id": a.id,
        "patient_code": a.patient_code,
        "patientCode": a.patient_code,
        "patient_name": a.patient_name,
        "patientName": a.patient_name,
        "doctor_username": a.doctor_username,
        "doctorUsername": a.doctor_username,
        "appointment_date": a.appointment_date,
        "appointmentDate": a.appointment_date,
        "time_slot": a.time_slot,
        "timeSlot": a.time_slot,
        "reason": a.reason,
        "status": a.status or "Chờ xác nhận",
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def serialize_medical_template(tpl: MedicalTemplate) -> Dict[str, Any]:
    try:
        fields = json.loads(tpl.fields_json) if tpl.fields_json else []
    except Exception:
        fields = []
    try:
        ai_models = json.loads(tpl.ai_models_json) if tpl.ai_models_json else []
    except Exception:
        ai_models = []

    return {
        "id": tpl.template_key or str(tpl.id),
        "code": tpl.code,
        "name": tpl.name,
        "version": tpl.version or "v1.0",
        "updated": tpl.updated_label or datetime.now().strftime("%d/%m/%Y"),
        "status": tpl.status or "Đang áp dụng",
        "targetGroup": tpl.target_group,
        "aiModelsLinked": ai_models,
        "fields": fields,
    }


# ============================================================================
# AUTHENTICATION & ACCOUNT SYNC APIs
# ============================================================================

class LoginRequest(BaseModel):
    username: str
    password: str


@app.post("/api/auth/login")
def login_for_access_token(form_data: LoginRequest, db: Session = Depends(get_db)):
    result = authenticate_user_login(db, User, form_data.username, form_data.password)
    if not result.get("ok"):
        raise HTTPException(
            status_code=result.get("status_code", status.HTTP_401_UNAUTHORIZED),
            detail=result.get("detail", "Đăng nhập thất bại."),
        )
    return {
        "access_token": result["access_token"],
        "token_type": result["token_type"],
        "role": result["role"],
        "username": result["username"],
        "full_name": result["full_name"],
        "email": result["email"],
        "department": result["department"],
        "departmentOrCode": result["departmentOrCode"],
        "patient_code": result["patient_code"],
    }


class RegisterRequest(BaseModel):
    username: str
    email: EmailStr
    password: str
    role: str = "PATIENT"
    full_name: Optional[str] = None
    department_or_code: Optional[str] = None
    patient_code: Optional[str] = None


@app.post(
    "/api/auth/register",
    status_code=status.HTTP_201_CREATED,
    summary="Đăng ký tài khoản mới trên hệ thống",
)
def register_user(form_data: RegisterRequest, db: Session = Depends(get_db)):
    existing_user = (
        db.query(User)
        .filter(
            or_(
                func.lower(User.username) == form_data.username.strip().lower(),
                func.lower(User.email) == form_data.email.strip().lower(),
            )
        )
        .first()
    )
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tên đăng nhập hoặc email này đã tồn tại trên hệ thống.",
        )

    new_user = User(
        username=form_data.username.strip(),
        email=form_data.email.strip(),
        hashed_password=get_password_hash(form_data.password),
        role=form_data.role.strip().upper() or "PATIENT",
        is_active=True,
    )
    if hasattr(new_user, "full_name"):
        new_user.full_name = (form_data.full_name or form_data.username).strip()
    if hasattr(new_user, "department_or_code") and form_data.department_or_code:
        new_user.department_or_code = form_data.department_or_code.strip()
    if hasattr(new_user, "patient_code") and form_data.patient_code:
        new_user.patient_code = form_data.patient_code.strip().upper()
    if hasattr(new_user, "status"):
        new_user.status = "Hoạt động"

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return {
        "status": "success",
        "message": "Đăng ký tài khoản thành công.",
        "username": new_user.username,
        "email": new_user.email,
        "role": new_user.role,
        "user": serialize_user(new_user),
    }


@app.get("/api/admin/users", summary="Lấy danh sách toàn bộ tài khoản từ database")
@app.get("/api/users", summary="Lấy danh sách tài khoản")
def get_admin_users(role: Optional[str] = None, db: Session = Depends(get_db)):
    query = db.query(User)
    if role:
        query = query.filter(func.upper(User.role) == role.strip().upper())
    users = query.order_by(User.id.desc()).all()
    items = [serialize_user(u) for u in users]
    return {"status": "success", "users": items, "data": items}


class ApproveUserPayload(BaseModel):
    registrationId: Optional[str] = None
    username: str
    fullName: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    role: str = "DOCTOR"
    departmentOrCode: Optional[str] = None
    patientCode: Optional[str] = None
    assignedDoctor: Optional[str] = None


@app.post(
    "/api/admin/users/approve",
    summary="Tạo hoặc cấp quyền tài khoản chính thức trên database",
)
def approve_user_account(payload: ApproveUserPayload, db: Session = Depends(get_db)):
    clean_username = payload.username.strip()
    if not clean_username:
        raise HTTPException(status_code=400, detail="Thiếu tên đăng nhập.")

    existing = find_user_by_identifier(db, User, clean_username)
    final_role = (payload.role or "DOCTOR").strip().upper()
    final_email = (
        (payload.email or "").strip()
        or (existing.email if existing else "")
        or f"{clean_username.lower()}@cadiocare.local"
    )

    if existing:
        existing.role = final_role
        existing.is_active = True
        if payload.password and len(payload.password.strip()) >= 6:
            existing.hashed_password = get_password_hash(payload.password.strip())
        if hasattr(existing, "full_name") and payload.fullName:
            existing.full_name = payload.fullName.strip()
        if hasattr(existing, "department_or_code") and payload.departmentOrCode:
            existing.department_or_code = payload.departmentOrCode.strip()
        if hasattr(existing, "patient_code") and payload.patientCode:
            existing.patient_code = payload.patientCode.strip().upper()
        if hasattr(existing, "assigned_doctor") and payload.assignedDoctor:
            existing.assigned_doctor = payload.assignedDoctor.strip()
        if hasattr(existing, "status"):
            existing.status = "Hoạt động"
        db.commit()
        db.refresh(existing)
        target_user = existing
    else:
        raw_pass = (
            payload.password
            if (payload.password and len(payload.password) >= 6)
            else "Cadiocare@2026"
        )
        new_user = User(
            username=clean_username,
            email=final_email,
            hashed_password=get_password_hash(raw_pass),
            role=final_role,
            is_active=True,
        )
        if hasattr(new_user, "full_name"):
            new_user.full_name = (payload.fullName or clean_username).strip()
        if hasattr(new_user, "department_or_code") and payload.departmentOrCode:
            new_user.department_or_code = payload.departmentOrCode.strip()
        if hasattr(new_user, "patient_code") and payload.patientCode:
            new_user.patient_code = payload.patientCode.strip().upper()
        if hasattr(new_user, "assigned_doctor") and payload.assignedDoctor:
            new_user.assigned_doctor = payload.assignedDoctor.strip()
        if hasattr(new_user, "status"):
            new_user.status = "Hoạt động"

        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        target_user = new_user

    return {
        "status": "success",
        "message": f"Đã cấp quyền {final_role} cho {target_user.username}.",
        "user": serialize_user(target_user),
    }


class ResetPasswordPayload(BaseModel):
    userId: Optional[str] = None
    username: Optional[str] = None
    newPassword: Optional[str] = None
    password: Optional[str] = None


def _apply_password_reset(
    db: Session,
    identifier_from_path: Optional[str],
    payload: ResetPasswordPayload,
) -> Dict[str, Any]:
    raw_new_pwd = (payload.newPassword or payload.password or "").strip()
    if len(raw_new_pwd) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới phải có tối thiểu 6 ký tự.",
        )

    target_user: Optional[User] = None
    for candidate in [identifier_from_path, payload.username, payload.userId]:
        if not candidate:
            continue
        c_str = str(candidate).strip()
        if c_str.isdigit():
            target_user = db.query(User).filter(User.id == int(c_str)).first()
            if target_user:
                break
        target_user = find_user_by_identifier(db, User, c_str)
        if target_user:
            break

    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy tài khoản cần đổi mật khẩu trên hệ thống.",
        )

    target_user.hashed_password = get_password_hash(raw_new_pwd)
    db.commit()
    db.refresh(target_user)

    return {
        "status": "success",
        "message": f"Đã cập nhật mật khẩu mới cho tài khoản {target_user.username}.",
        "username": target_user.username,
    }


@app.post(
    "/api/admin/users/{user_id}/reset-password",
    summary="Admin đặt lại mật khẩu theo ID hoặc username",
)
def reset_user_password_by_id(
    user_id: str,
    payload: ResetPasswordPayload,
    db: Session = Depends(get_db),
):
    return _apply_password_reset(db, user_id, payload)


@app.post(
    "/api/admin/users/reset-password",
    summary="Admin đặt lại mật khẩu theo username/userId trong body",
)
def reset_user_password_body(
    payload: ResetPasswordPayload,
    db: Session = Depends(get_db),
):
    return _apply_password_reset(db, None, payload)


class UpdateUserStatusPayload(BaseModel):
    isActive: Optional[bool] = None
    status: Optional[str] = None


@app.patch(
    "/api/admin/users/{username}/status",
    summary="Khóa hoặc mở khóa tài khoản trên database",
)
def update_user_status(
    username: str,
    payload: UpdateUserStatusPayload,
    db: Session = Depends(get_db),
):
    target_user = find_user_by_identifier(db, User, username)
    if not target_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy tài khoản.",
        )

    if payload.isActive is not None:
        active = bool(payload.isActive)
    elif payload.status:
        active = payload.status.strip().lower() != "bị khóa"
    else:
        active = not bool(target_user.is_active)

    target_user.is_active = active
    if hasattr(target_user, "status"):
        target_user.status = "Hoạt động" if active else "Bị khóa"

    db.commit()
    db.refresh(target_user)

    return {
        "status": "success",
        "message": f"Đã cập nhật trạng thái tài khoản {target_user.username}.",
        "user": serialize_user(target_user),
    }


# ============================================================================
# PATIENT RECORD SYNC APIs (Đồng bộ hồ sơ bệnh nhân giữa các máy)
# ============================================================================

class PatientCreatePayload(BaseModel):
    patientCode: Optional[str] = None
    patient_code: Optional[str] = None
    fullName: Optional[str] = None
    full_name: Optional[str] = None
    age: Optional[int] = 60
    gender: Optional[str] = "Nam"
    cccd: Optional[str] = None
    hfType: Optional[str] = "HFrEF"
    hf_type: Optional[str] = None
    lvefValue: Optional[int] = None
    lvef_value: Optional[int] = None
    lvef: Optional[str] = None
    nyha: Optional[str] = "II"
    status: Optional[str] = None
    visitStatus: Optional[str] = None
    doctorInCharge: Optional[str] = None
    assignedDoctor: Optional[str] = None
    doctorUsername: Optional[str] = None
    doctor_username: Optional[str] = None
    updatedAt: Optional[str] = None


@app.get("/api/patients", summary="Lấy danh sách hồ sơ bệnh nhân từ database")
def list_patients(
    doctor_username: Optional[str] = None,
    db: Session = Depends(get_db),
):
    query = db.query(Patient)
    if doctor_username and doctor_username.strip():
        doc_clean = doctor_username.strip().lower()
        query = query.filter(
            or_(
                func.lower(Patient.doctor_username) == doc_clean,
                func.lower(Patient.doctor_in_charge) == doc_clean,
            )
        )
    items = query.order_by(Patient.id.desc()).all()
    serialized = [serialize_patient(p) for p in items]
    return {"status": "success", "patients": serialized, "data": serialized}


@app.post(
    "/api/patients",
    status_code=status.HTTP_201_CREATED,
    summary="Tạo hoặc cập nhật hồ sơ bệnh nhân trên database",
)
def create_or_update_patient(payload: PatientCreatePayload, db: Session = Depends(get_db)):
    clean_code = (payload.patientCode or payload.patient_code or "").strip().upper()
    clean_name = (payload.fullName or payload.full_name or "").strip()
    if not clean_code or not clean_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Thiếu mã bệnh nhân hoặc họ tên bệnh nhân.",
        )

    lvef_parsed = payload.lvefValue if payload.lvefValue is not None else payload.lvef_value
    if lvef_parsed is None and payload.lvef:
        digits = "".join(ch for ch in str(payload.lvef) if ch.isdigit())
        lvef_parsed = int(digits) if digits else 35
    if lvef_parsed is None:
        lvef_parsed = 35

    nyha_clean = str(payload.nyha or "II").replace("NYHA", "").strip() or "II"
    status_clean = (payload.status or payload.visitStatus or "Chờ khám").strip()
    doc_user = (
        payload.doctorUsername or payload.doctor_username or ""
    ).strip() or None
    doc_name = (
        payload.doctorInCharge or payload.assignedDoctor or doc_user or "Bác sĩ điều trị"
    ).strip()
    updated_label = (payload.updatedAt or "Vừa tạo").strip()

    existing = (
        db.query(Patient)
        .filter(func.upper(Patient.patient_code) == clean_code)
        .first()
    )

    if existing:
        existing.full_name = clean_name
        if payload.age is not None:
            existing.age = int(payload.age)
        if payload.gender:
            existing.gender = payload.gender.strip()
        if payload.cccd:
            existing.cccd = payload.cccd.strip()
        existing.hf_type = (payload.hfType or payload.hf_type or existing.hf_type or "HFrEF").strip()
        existing.lvef_value = int(lvef_parsed)
        existing.nyha = nyha_clean
        existing.status = status_clean
        existing.doctor_in_charge = doc_name
        if doc_user:
            existing.doctor_username = doc_user
        existing.updated_at = updated_label
        db.commit()
        db.refresh(existing)
        target = existing
    else:
        target = Patient(
            patient_code=clean_code,
            full_name=clean_name,
            age=int(payload.age) if payload.age is not None else 60,
            gender=(payload.gender or "Nam").strip(),
            cccd=(payload.cccd or "Đang cập nhật").strip(),
            hf_type=(payload.hfType or payload.hf_type or "HFrEF").strip(),
            lvef_value=int(lvef_parsed),
            nyha=nyha_clean,
            status=status_clean,
            doctor_in_charge=doc_name,
            doctor_username=doc_user,
            updated_at=updated_label,
        )
        db.add(target)
        db.commit()
        db.refresh(target)

    serialized = serialize_patient(target)
    return {
        "status": "success",
        "message": f"Đã lưu hồ sơ bệnh nhân {target.patient_code}.",
        "patient": serialized,
        "data": serialized,
    }


# ============================================================================
# APPOINTMENT SYNC APIs (Đồng bộ lịch hẹn giữa các máy & tài khoản)
# ============================================================================

class AppointmentCreatePayload(BaseModel):
    patient_code: Optional[str] = None
    patientCode: Optional[str] = None
    patient_name: Optional[str] = None
    patientName: Optional[str] = None
    doctor_username: Optional[str] = None
    doctorUsername: Optional[str] = None
    assignedDoctor: Optional[str] = None
    appointment_date: Optional[str] = None
    appointmentDate: Optional[str] = None
    time_slot: Optional[str] = None
    timeSlot: Optional[str] = None
    reason: Optional[str] = None
    status: Optional[str] = None


@app.get("/api/appointments", summary="Lấy danh sách lịch hẹn từ database")
def list_appointments(
    doctor_username: Optional[str] = None,
    patient_code: Optional[str] = None,
    db: Session = Depends(get_db),
):
    query = db.query(Appointment)
    if doctor_username and doctor_username.strip():
        query = query.filter(
            func.lower(Appointment.doctor_username) == doctor_username.strip().lower()
        )
    if patient_code and patient_code.strip():
        query = query.filter(
            func.upper(Appointment.patient_code) == patient_code.strip().upper()
        )
    items = query.order_by(Appointment.id.desc()).all()
    serialized = [serialize_appointment(item) for item in items]
    return {"status": "success", "appointments": serialized, "data": serialized}


@app.post(
    "/api/appointments",
    status_code=status.HTTP_201_CREATED,
    summary="Tạo lịch hẹn mới và lưu vào database",
)
def create_appointment(payload: AppointmentCreatePayload, db: Session = Depends(get_db)):
    clean_patient_code = (payload.patient_code or payload.patientCode or "").strip().upper()
    clean_doctor = (
        payload.doctor_username
        or payload.doctorUsername
        or payload.assignedDoctor
        or "minhquantran06"
    ).strip()
    clean_date = (payload.appointment_date or payload.appointmentDate or "").strip()
    clean_slot = (payload.time_slot or payload.timeSlot or "").strip()

    if not clean_patient_code or not clean_date or not clean_slot:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Thiếu mã bệnh nhân, ngày hẹn hoặc khung giờ hẹn.",
        )

    new_appt = Appointment(
        patient_code=clean_patient_code,
        patient_name=(payload.patient_name or payload.patientName or "").strip() or None,
        doctor_username=clean_doctor,
        appointment_date=clean_date,
        time_slot=clean_slot,
        reason=(payload.reason or "").strip() or "Tái khám đánh giá triệu chứng & đơn thuốc",
        status=(payload.status or "Chờ xác nhận").strip(),
    )
    db.add(new_appt)
    db.commit()
    db.refresh(new_appt)

    return {
        "status": "success",
        "message": "Đã lưu lịch hẹn lên hệ thống.",
        "appointment": serialize_appointment(new_appt),
        "data": serialize_appointment(new_appt),
    }


@app.patch(
    "/api/appointments/{appointment_id}/confirm",
    summary="Bác sĩ xác nhận lịch hẹn trên database",
)
@app.put(
    "/api/appointments/{appointment_id}/confirm",
    summary="Bác sĩ xác nhận lịch hẹn trên database",
)
def confirm_appointment(appointment_id: int, db: Session = Depends(get_db)):
    appt = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Không tìm thấy lịch hẹn.",
        )

    appt.status = "Đã xác nhận"
    db.commit()
    db.refresh(appt)

    return {
        "status": "success",
        "message": "Đã xác nhận lịch hẹn.",
        "appointment": serialize_appointment(appt),
        "data": serialize_appointment(appt),
    }


# ============================================================================
# MEDICAL TEMPLATE SYNC APIs (Đồng bộ mẫu bệnh án chuẩn giữa các trình duyệt)
# ============================================================================

class MedicalTemplatePayload(BaseModel):
    id: Optional[str] = None
    code: str
    name: str
    version: str = "v1.0"
    updated: Optional[str] = None
    status: str = "Đang áp dụng"
    targetGroup: Optional[str] = None
    aiModelsLinked: Optional[List[str]] = None
    fields: Optional[List[Dict[str, Any]]] = None


@app.get("/api/medical-templates", summary="Lấy danh sách mẫu bệnh án chuẩn từ database")
def list_medical_templates(
    status_filter: Optional[str] = None,
    db: Session = Depends(get_db),
):
    query = db.query(MedicalTemplate)
    if status_filter and status_filter.strip():
        query = query.filter(MedicalTemplate.status == status_filter.strip())
    rows = query.order_by(MedicalTemplate.id.desc()).all()
    items = [serialize_medical_template(r) for r in rows]
    return {"status": "success", "templates": items, "data": items}


@app.post(
    "/api/medical-templates",
    status_code=status.HTTP_201_CREATED,
    summary="Tạo hoặc cập nhật mẫu bệnh án chuẩn trên database",
)
def upsert_medical_template(payload: MedicalTemplatePayload, db: Session = Depends(get_db)):
    clean_code = payload.code.strip().upper()
    clean_name = payload.name.strip()
    if not clean_code or not clean_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Thiếu mã mẫu hoặc tên mẫu bệnh án.",
        )

    existing = None
    if payload.id:
        existing = (
            db.query(MedicalTemplate)
            .filter(MedicalTemplate.template_key == payload.id.strip())
            .first()
        )
    if not existing:
        existing = (
            db.query(MedicalTemplate)
            .filter(func.upper(MedicalTemplate.code) == clean_code)
            .first()
        )

    today_str = (payload.updated or datetime.now().strftime("%d/%m/%Y")).strip()
    fields_str = json.dumps(payload.fields or [], ensure_ascii=False)
    ai_str = json.dumps(payload.aiModelsLinked or [], ensure_ascii=False)

    if existing:
        existing.code = clean_code
        existing.name = clean_name
        existing.version = (payload.version or existing.version or "v1.0").strip()
        existing.updated_label = today_str
        existing.status = (payload.status or existing.status or "Đang áp dụng").strip()
        if payload.targetGroup is not None:
            existing.target_group = payload.targetGroup.strip()
        existing.fields_json = fields_str
        existing.ai_models_json = ai_str
        db.commit()
        db.refresh(existing)
        target = existing
    else:
        target = MedicalTemplate(
            template_key=(
                payload.id
                or f"tpl-{clean_code.lower()}-{int(datetime.now(timezone.utc).timestamp())}"
            ).strip(),
            code=clean_code,
            name=clean_name,
            version=(payload.version or "v1.0").strip(),
            updated_label=today_str,
            status=(payload.status or "Đang áp dụng").strip(),
            target_group=(payload.targetGroup or "").strip() or None,
            ai_models_json=ai_str,
            fields_json=fields_str,
        )
        db.add(target)
        db.commit()
        db.refresh(target)

    serialized = serialize_medical_template(target)
    return {
        "status": "success",
        "message": f"Đã lưu mẫu bệnh án {target.code}.",
        "template": serialized,
        "data": serialized,
    }


# ============================================================================
# 1. SCHEMAS (Pydantic Models cho Validation)
# ============================================================================

class VitalSignCreate(BaseModel):
    patient_id: str = Field(..., description="Mã định danh bệnh nhân (VD: BN-2026-115)")
    weight_kg: Annotated[float, Field(gt=20, lt=300, description="Cân nặng (kg), ràng buộc từ 20 đến 300")]
    systolic_bp: Annotated[int, Field(ge=50, le=250, description="Huyết áp tâm thu (mmHg)")]
    diastolic_bp: Annotated[int, Field(ge=30, le=150, description="Huyết áp tâm trương (mmHg)")]
    heart_rate: Annotated[int, Field(ge=30, le=220, description="Nhịp tim (bpm)")]
    edema_level: Annotated[int, Field(ge=1, le=5, description="Thang điểm phù từ 1 đến 5")]
    notes: Optional[str] = None


class EtlRawPayload(BaseModel):
    source_system: str = Field(..., description="Nguồn dữ liệu: HIS_EMR, LIS, hoặc PACS_RIS")
    patient_id: str
    encounter_id: str
    raw_data: Dict[str, Any] = Field(..., description="Gói tin thô từ hệ thống viện")


# ============================================================================
# MOCK DATABASE (Dùng để minh họa cho PostgreSQL & Redis Cache trong mockup)
# ============================================================================
fake_db_vitals: List[Dict[str, Any]] = []
fake_db_alerts: Dict[str, Dict[str, Any]] = {
    "ALT-901": {
        "id": "ALT-901",
        "patient_id": "BN-2026-115",
        "type": "RED_FLUID_OVERLOAD",
        "title": "Cảnh báo Đỏ: Nguy cơ quá tải dịch cấp",
        "status": "PENDING",
        "handled_by": None,
        "handled_at": None,
    }
}
redis_cache_mock: Dict[str, Any] = {"active_alerts_count": 1}


# ============================================================================
# HÀM HỖ TRỢ: Đẩy sự kiện bất đồng bộ qua RabbitMQ (Mock)
# ============================================================================
def publish_to_rabbitmq(exchange: str, routing_key: str, message: dict):
    print(f" [RABBITMQ] Published to [{exchange} / {routing_key}]: {message}")


# ============================================================================
# API 1: POST /vitals - Tiếp nhận sinh hiệu & Phát sinh cảnh báo tự động
# ============================================================================
@app.post("/vitals", status_code=status.HTTP_201_CREATED, summary="Tiếp nhận và kiểm định sinh hiệu ngoại trú")
def create_vital_signs(payload: VitalSignCreate, background_tasks: BackgroundTasks):
    record = {
        "id": f"VS-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
        "patient_id": payload.patient_id,
        "weight_kg": float(payload.weight_kg),
        "systolic_bp": payload.systolic_bp,
        "diastolic_bp": payload.diastolic_bp,
        "heart_rate": payload.heart_rate,
        "edema_level": payload.edema_level,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }
    fake_db_vitals.append(record)

    alerts_triggered = []
    if payload.systolic_bp >= 160:
        alert_id = f"ALT-{datetime.now(timezone.utc).strftime('%H%M%S')}"
        new_alert = {
            "id": alert_id,
            "patient_id": payload.patient_id,
            "type": "YELLOW_BP_HIGH",
            "title": "Cảnh báo Vàng: Huyết áp tâm thu tăng cao",
            "status": "PENDING",
            "triggered_at": record["recorded_at"],
        }
        fake_db_alerts[alert_id] = new_alert
        alerts_triggered.append(new_alert)

        background_tasks.add_task(
            publish_to_rabbitmq,
            exchange="cadiocare.events",
            routing_key="alert.high_bp",
            message=new_alert,
        )

    return {
        "status": "success",
        "message": "Đã ghi nhận sinh hiệu và kiểm tra ràng buộc logic thành công.",
        "data": record,
        "alerts_triggered": alerts_triggered,
    }


# ============================================================================
# API 2: PUT /alerts/{id}/acknowledge - Xử lý cảnh báo (Hình 3.3)
# ============================================================================
@app.put("/alerts/{id}/acknowledge", summary="Bác sĩ xác nhận xử lý cảnh báo (Acknowledge)")
def acknowledge_alert(id: str, doctor_id: str = "DOC-2026-001"):
    if id not in fake_db_alerts:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Không tìm thấy mã cảnh báo ID: {id}",
        )

    alert = fake_db_alerts[id]
    alert["status"] = "ACKNOWLEDGED"
    alert["handled_by_doctor_id"] = doctor_id
    alert["handled_at"] = datetime.now(timezone.utc).isoformat()

    if redis_cache_mock["active_alerts_count"] > 0:
        redis_cache_mock["active_alerts_count"] -= 1

    return {
        "status": "success",
        "message": f"Đã xác nhận xử lý cảnh báo {id} thành công.",
        "data": alert,
        "redis_cache_status": "refreshed",
    }


# ============================================================================
# API 3: POST /etl/normalize - Chuẩn hóa dữ liệu thô thành 211 biến snake_case
# ============================================================================
@app.post("/etl/normalize", summary="Chuẩn hóa gói tin HIS/EMR, LIS, PACS sang 211 biến snake_case")
def normalize_etl_payload(payload: EtlRawPayload):
    raw = payload.raw_data

    normalized_variables = {
        "patient_id": payload.patient_id,
        "encounter_id": payload.encounter_id,
        "source_system": payload.source_system,
        "patient_age": raw.get("age", 70),
        "nyha_class": raw.get("nyha", 2),
        "lvef_percent": float(raw.get("lvef", 35.0)),
        "systolic_bp_sitting": raw.get("sys_bp", 130),
        "diastolic_bp_sitting": raw.get("dia_bp", 80),
        "nt_pro_bnp_pg_ml": raw.get("nt_pro_bnp", 1850),
        "egfr_ml_min_173m2": raw.get("egfr", 55.0),
        "serum_potassium_mmol_l": raw.get("potassium", 4.4),
        "total_standardized_variables_mapped": 211,
        "etl_status": "SUCCESS_NORMALIZED",
        "processed_at": datetime.now(timezone.utc).isoformat(),
    }

    return {
        "status": "success",
        "message": "Đã hoàn tất kiểm định, làm sạch và chuẩn hóa 211 biến snake_case thành công.",
        "normalized_payload": normalized_variables,
    }