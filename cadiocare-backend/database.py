import os
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import declarative_base, sessionmaker

# Lấy chuỗi kết nối từ Render (DATABASE_URL), loại bỏ khoảng trắng hoặc dấu ngoặc kép thừa nếu có
raw_db_url = os.getenv("DATABASE_URL", "").strip().strip('"').strip("'")

# Phát hiện môi trường Render để không rơi nhầm về localhost
is_render = bool(os.getenv("RENDER") or os.getenv("RENDER_SERVICE_ID"))

if not raw_db_url:
    if is_render:
        raise RuntimeError(
            "LỖI CẤU HÌNH RENDER: Chưa thiết lập biến môi trường DATABASE_URL trong mục Environment của Render!"
        )
    SQLALCHEMY_DATABASE_URL = "postgresql://postgres:Lamvlog06@localhost:5432/Cadiocare_db"
else:
    SQLALCHEMY_DATABASE_URL = raw_db_url

# Fix lỗi compatibility nếu Render/Neon cung cấp URL dạng postgres:// thay vì postgresql://
if SQLALCHEMY_DATABASE_URL.startswith("postgres://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgres://", "postgresql://", 1)

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
)

# Kiểm tra log kết nối khi khởi động app
try:
    inspector = inspect(engine)
    print("=== ĐANG KẾT NỐI DATABASE:", engine.url.render_as_string(hide_password=True))
    print("=== CÁC BẢNG TRONG DB NÀY:", inspector.get_table_names())
except Exception as e:
    print("=== LỖI KẾT NỐI DATABASE:", e)
    raise

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


# Dependency dùng để gọi session database trong các FastAPI Endpoint
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()