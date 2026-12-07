from sqlalchemy import Column, Integer, String, Boolean, DateTime, Text
from datetime import datetime
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=True)
    email = Column(String(100), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False)  # DOCTOR, PATIENT, NURSE, ADMIN
    department_or_code = Column(String(120), nullable=True)
    patient_code = Column(String(50), nullable=True, index=True)
    assigned_doctor = Column(String(120), nullable=True)
    status = Column(String(30), default="Hoạt động")  # Hoạt động, Bị khóa, Chờ duyệt
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Patient(Base):
    __tablename__ = "patients"

    id = Column(Integer, primary_key=True, index=True)
    patient_code = Column(String(50), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=False)
    age = Column(Integer, default=60)
    gender = Column(String(20), default="Nam")
    cccd = Column(String(50), nullable=True)
    hf_type = Column(String(20), default="HFrEF")       # HFrEF, HFmrEF, HFpEF
    lvef_value = Column(Integer, default=35)
    nyha = Column(String(20), default="II")             # I, II, III, IV
    status = Column(String(30), default="Chờ khám")     # Chờ khám, Đang khám, Đã hoàn tất
    doctor_in_charge = Column(String(120), nullable=True)
    doctor_username = Column(String(50), index=True, nullable=True)
    updated_at = Column(String(50), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class Appointment(Base):
    __tablename__ = "appointments"

    id = Column(Integer, primary_key=True, index=True)
    patient_code = Column(String(50), index=True, nullable=False)
    patient_name = Column(String(120), nullable=True)
    doctor_username = Column(String(50), index=True, nullable=False)
    appointment_date = Column(String(30), nullable=False)   # VD: 2026-12-24
    time_slot = Column(String(50), nullable=False)          # VD: 09:00 - 09:30
    reason = Column(String(255), nullable=True)
    status = Column(String(30), default="Chờ xác nhận")     # Chờ xác nhận, Đã xác nhận, Đã hủy
    created_at = Column(DateTime, default=datetime.utcnow)


class MedicalTemplate(Base):
    __tablename__ = "medical_templates"

    id = Column(Integer, primary_key=True, index=True)
    template_key = Column(String(80), unique=True, index=True, nullable=False)
    code = Column(String(60), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    version = Column(String(30), default="v1.0")
    updated_label = Column(String(40), nullable=True)
    status = Column(String(30), default="Đang áp dụng")  # Đang áp dụng, Bản nháp, Lưu trữ
    target_group = Column(String(200), nullable=True)
    ai_models_json = Column(Text, nullable=True)
    fields_json = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)