"""Small client for the public stock pages of e-RaktKosh (eraktkosh.mohfw.gov.in).

e-RaktKosh is the Government of India's blood-bank portal. Its public "Blood Availability"
page loads a JSON table per state and blood component. We ask for one state and one
component at a time, with a pause between requests, and parse the HTML snippets inside.
"""
import json
import re
import time
from datetime import datetime, timezone, timedelta

import requests

BASE = "https://eraktkosh.mohfw.gov.in/BLDAHIMS/bloodbank/"
IST = timezone(timedelta(hours=5, minutes=30))

# e-RaktKosh component codes, grouped into the three things a patient is prescribed.
COMPONENTS = {
    "rbc": {"11": "Whole Blood", "12": "Packed Red Blood Cells", "28": "SAGM Packed Red Blood Cells"},
    "plasma": {"13": "Fresh Frozen Plasma"},
    "platelets": {"20": "Platelet Concentrate", "14": "Single Donor Platelet", "23": "Random Donor Platelets"},
}
GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]

_UNITS = re.compile(r"\b(AB|A|B|O)\s*([+-])\s*ve\s*:\s*(\d+)", re.I)
_TIME = re.compile(r"(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)")
_TAG = re.compile(r"<[^>]+>")


def clean(s):
    return re.sub(r"\s+", " ", _TAG.sub(" ", s or "")).strip(" ,")


def parse_units(html):
    """'Available, B+Ve:11, AB-Ve:2' -> {'B+': 11, 'AB-': 2}. 'Not Available' -> {}."""
    out = {}
    for g, sign, n in _UNITS.findall(html or ""):
        key = g.upper() + sign
        out[key] = out.get(key, 0) + int(n)
    return out


def parse_bank(cell):
    """The name cell is 'Name<br/>Address, City, District, State<br/>Phone: .. ,Fax: .., Email: ..'."""
    parts = (cell or "").split("<br/>")
    name = clean(parts[0])
    address = clean(parts[1]) if len(parts) > 1 else ""
    contact = parts[2] if len(parts) > 2 else ""
    phone = re.search(r"Phone:\s*([^,]*(?:,[^,F]*)*?)\s*,\s*Fax", contact)
    email = re.search(r"Email:\s*([^\s,<]+@[^\s,<]+)", contact)
    toks = [t.strip() for t in address.split(",") if t.strip()]
    district = toks[-2] if len(toks) >= 2 else ""
    return {
        "name": name,
        "address": address,
        "district_raw": district,
        "phone": clean(phone.group(1)) if phone else "",
        "email": email.group(1) if email else "",
    }


def parse_phones(s):
    """Split '9822758441/ 9850314561' or '28647003/4' into dialable numbers (best effort)."""
    nums = []
    for p in re.split(r"[/,;]| or ", s or ""):
        d = re.sub(r"[^\d+]", "", p)
        if len(d) >= 6:
            nums.append(d)
    return nums[:3]


def parse_time(cell, now):
    """Stock time is 'YYYY-mm-dd HH:MM:SS' (IST) or a 'live stock' badge meaning real-time."""
    m = _TIME.search(cell or "")
    if m:
        return datetime.fromisoformat(m.group(1)).replace(tzinfo=IST), False
    return now, "live_stock" in (cell or "")


class Client:
    def __init__(self, pause=2.0, timeout=60):
        self.s = requests.Session()
        self.s.headers.update({
            "User-Agent": "BloodLink/1.0 (open-source research project; github.com/Rugved3012/Bloodlink)",
            "Referer": BASE + "stockAvailability.cnt",
            "X-Requested-With": "XMLHttpRequest",
        })
        self.pause, self.timeout = pause, timeout
        self.s.get(BASE + "stockAvailability.cnt", timeout=timeout)

    def stock(self, state_code, component):
        url = (BASE + "nearbyBB.cnt?hmode=GETNEARBYSTOCKDETAILS"
               f"&stateCode={state_code}&districtCode=-1&bloodGroup=all&bloodComponent={component}&lang=0")
        for attempt in range(3):
            try:
                r = self.s.get(url, timeout=self.timeout)
                r.raise_for_status()
                time.sleep(self.pause)
                # The portal sends Windows-1252 bytes (curly quotes in names), not UTF-8.
                return json.loads(r.content.decode("cp1252", errors="replace"))["data"]
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(10 * (attempt + 1))
