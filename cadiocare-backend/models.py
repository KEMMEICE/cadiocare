from sqlalchemy import Column, Integer, String, Boolean, DateTime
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