"""Seed or update a shop in MongoDB Atlas and generate a desktop pairing code."""
import argparse
import os
import secrets
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.auth import hash_secret
from app.db import get_db


def main():
    parser = argparse.ArgumentParser(description="Seed a print shop and generate a pairing code")
    parser.add_argument("--shop-id", default="demo-shop")
    parser.add_argument("--name", default="Campus Xerox & Print")
    parser.add_argument("--phone", default="9999999999")
    parser.add_argument("--upi-id", default="")
    args = parser.parse_args()

    db = get_db()
    pairing_code = secrets.token_hex(3).upper()  # 6-char code
    now = datetime.now(timezone.utc)

    default_rates = {
        "bw_single": 2.0,
        "bw_double": 1.5,
        "color_single": 10.0,
        "color_double": 10.0,
        "a3_multiplier": 2.0,
        "binding": 30.0,
        "stapling": 5.0,
    }

    db.shops.update_one(
        {"shop_id": args.shop_id},
        {
            "$set": {
                "name": args.name,
                "owner_phone": args.phone,
                "upi_id": args.upi_id,
                "is_open": True,
                "pairing_code_hash": hash_secret(pairing_code),
                "pairing_code_expires_at": now + timedelta(hours=24),
            },
            "$setOnInsert": {
                "shop_id": args.shop_id,
                "rates": default_rates,
                "razorpay_enabled": False,
                "created_at": now,
            },
        },
        upsert=True,
    )

    print(f"Shop ready: {args.shop_id} ({args.name})")
    print(f"Pairing Code (valid 24h): {pairing_code}")
    print(f"Customer QR URL: /?shop={args.shop_id}")


if __name__ == "__main__":
    main()
