from typing import Literal, Optional
from pydantic import BaseModel, Field


class FileOptions(BaseModel):
    copies: int = Field(default=1, ge=1, le=500)
    color: Literal["bw", "color"] = "bw"
    sides: Literal["single", "double"] = "single"
    paper: Literal["A4", "A3", "Legal"] = "A4"
    page_range: str = "all"
    pages_per_sheet: Literal[1, 2, 4] = 1
    binding: bool = False
    stapling: bool = False


class JobFileIn(BaseModel):
    original_name: str
    ext: str
    mime: str = "application/octet-stream"
    size: int = Field(gt=0)
    media_url: str
    pages_known: bool = True
    page_count: int = Field(default=1, ge=1, le=10000)
    page_count_source: Literal["exact", "metadata", "manual"] = "exact"
    options: FileOptions = Field(default_factory=FileOptions)


class CreateJobIn(BaseModel):
    shop_id: str
    idempotency_key: str
    customer_name: str = Field(min_length=1, max_length=100)
    customer_phone: str = Field(min_length=6, max_length=20)
    notes: str = Field(default="", max_length=500)
    payment_mode: Literal["upi", "counter", "razorpay"] = "counter"
    customer_lat: Optional[float] = None
    customer_lng: Optional[float] = None
    visit_id: Optional[str] = None
    files: list[JobFileIn] = Field(min_length=1, max_length=25)


class UploadTicketIn(BaseModel):
    shop_id: str
    customer_lat: Optional[float] = None
    customer_lng: Optional[float] = None


class DesktopPairIn(BaseModel):
    shop_id: str
    pairing_code: str


class DesktopJobPatchIn(BaseModel):
    status: Optional[
        Literal["uploaded", "queued", "printing", "ready", "collected", "failed", "rejected", "expired"]
    ] = None
    reject_reason: Optional[str] = None
    total_price: Optional[float] = Field(default=None, ge=0)
    payment_status: Optional[Literal["pending", "paid", "failed"]] = None
    txn_ref: Optional[str] = None
    files: Optional[list[dict]] = None


class GeofenceConfig(BaseModel):
    enabled: bool = False
    lat: float = 0.0
    lng: float = 0.0
    radius_meters: int = Field(default=150, ge=20, le=10000)
    map_link: str = ""


class PublicRegisterShopIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    area: str = Field(min_length=2, max_length=100)
    address: str = Field(default="", max_length=200)
    owner_phone: str = Field(min_length=6, max_length=20)
    upi_id: str = Field(default="", max_length=80)
    lat: Optional[float] = None
    lng: Optional[float] = None


class VisitIn(BaseModel):
    visit_id: str


class DesktopShopPatchIn(BaseModel):
    is_open: Optional[bool] = None
    name: Optional[str] = None
    area: Optional[str] = None
    address: Optional[str] = None
    upi_id: Optional[str] = None
    razorpay_enabled: Optional[bool] = None
    rates: Optional[dict] = None
    geofence: Optional[GeofenceConfig] = None
