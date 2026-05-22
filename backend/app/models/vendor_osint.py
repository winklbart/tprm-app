from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class VendorOSINTResult(Base):
    """Latest OSINT result per vendor per source (mirrors SecurityScanResult)."""

    __tablename__ = "vendor_osint_results"
    __table_args__ = (UniqueConstraint("vendor_id", "source", name="uq_osint_vendor_source"),)

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    vendor_id: Mapped[int] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(50), nullable=False)  # hibp | crtsh | dns | tls_headers | sanctions | ai_osint
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")  # pending | running | completed | failed
    results: Mapped[dict | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)
    scanned_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)


class VendorOSINTSnapshot(Base):
    """Append-only roll-up per OSINT run. Basis for drift detection in continuous monitoring."""

    __tablename__ = "vendor_osint_snapshots"

    id: Mapped[int] = mapped_column(primary_key=True, index=True)
    vendor_id: Mapped[int] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True)
    overall_score: Mapped[float | None] = mapped_column(Float)  # 0-100
    summary: Mapped[dict | None] = mapped_column(JSONB)  # { summary, findings[], suggested_risks[], enrichment[], sources[] }
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, nullable=False)
