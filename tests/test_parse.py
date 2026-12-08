from datetime import datetime

from collector.collect import district_code
from collector.erakt import IST, parse_bank, parse_phones, parse_time, parse_units


def test_units():
    html = "<p class='text-success'>Available, B+Ve:11, AB-Ve:2, O+Ve: 4</p>"
    assert parse_units(html) == {"B+": 11, "AB-": 2, "O+": 4}
    assert parse_units("<p class='text-danger'>Not Available</p>") == {}


def test_bank():
    cell = ("Jankalyan Blood Centre<br/>12, Main Road, Nashik, Nashik, Maharashtra"
            "<br/>Phone: 9822758441/ 9850314561 ,Fax: -, Email: jk@example.org")
    b = parse_bank(cell)
    assert b["name"] == "Jankalyan Blood Centre"
    assert b["district_raw"] == "Nashik"
    assert b["email"] == "jk@example.org"
    assert parse_phones(b["phone"]) == ["9822758441", "9850314561"]


def test_district_names():
    assert district_code("Nashik") == "516"
    assert district_code("Nanded (Blood Bank)") == district_code("vishnupuri")
    assert district_code("Aurangabad") == "515"
    assert district_code("Atlantis") is None


def test_time():
    now = datetime(2026, 12, 8, 12, 0, tzinfo=IST)
    t, live = parse_time("2026-12-07 09:30:00", now)
    assert t.isoformat() == "2026-12-07T09:30:00+05:30" and not live
    assert parse_time("<img src='live_stock.gif'>", now) == (now, True)
