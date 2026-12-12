import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGroup, parseDistrict, parseQuestion, severity, findBanks, districtStock } from "../site/core.js";

const districts = JSON.parse(readFileSync(new URL("../site/districts.json", import.meta.url)));
const map = JSON.parse(readFileSync(new URL("../site/map.json", import.meta.url)));
const name = (q) => parseDistrict(q, districts)?.en;

test("blood groups in three languages", () => {
  assert.equal(parseGroup("need O- urgently"), "O-");
  assert.equal(parseGroup("ab negative"), "AB-");
  assert.equal(parseGroup("B +ve"), "B+");
  assert.equal(parseGroup("बी पॉझिटिव्ह रक्त"), "B+");
  assert.equal(parseGroup("ओ नेगेटिव खून"), "O-");
  assert.equal(parseGroup("about blood"), null);
});

test("districts by new, old and local names", () => {
  assert.equal(name("near Nashik"), "Nashik");
  assert.match(name("blood in aurangabad"), /Sambhajinagar/);
  assert.equal(name("पुणे में"), "Pune");
  assert.equal(name("nothing here"), undefined);
});

test("Marathi place-name endings and Mumbai in Devanagari", () => {
  assert.equal(name("ओ निगेटिव्ह पुण्यात"), "Pune");
  assert.equal(name("ठाण्याजवळ रक्तपेढी"), "Thane");
  assert.equal(name("साताऱ्यात बी पॉझिटिव्ह"), "Satara");
  assert.equal(name("भंडाऱ्यात"), "Bhandara");
  assert.equal(name("कोल्हापुरात रक्त"), "Kolhapur");
  assert.equal(name("नागपुरात"), "Nagpur");
  assert.equal(name("मुंबई में A+"), "Mumbai City");
  assert.equal(name("मुंबई उपनगरात"), "Mumbai Suburban");
});

test("question intents", () => {
  assert.equal(parseQuestion("How do I register as a donor?", districts).intent, "donor");
  const q = parseQuestion("Which districts have an O- shortage?", districts);
  assert.deepEqual([q.intent, q.group], ["shortage", "O-"]);
  assert.equal(parseQuestion("B+ near Nashik", districts).intent, "find");
  assert.equal(parseQuestion("hello", districts).intent, "help");
});

const now = "2026-12-08T12:00+05:30";
const bank = (id, district, units, updated = now) => ({ id, district, updated, live: false, stock: { rbc: units } });

test("severity rules", () => {
  const ds = districtStock([bank("a", "508", { "O-": 0, "B+": 12, "A+": 40 }), bank("b", "508", { "O-": 5 }, "2026-10-01T00:00+05:30")], ["508"], "rbc", now);
  assert.equal(ds.reporting, 1); // the stale bank is not counted
  assert.equal(severity(ds, "O-"), "critical");
  assert.equal(severity(ds, "B+"), "moderate");
  assert.equal(severity(ds, "A+"), "ok");
  assert.equal(severity(ds), "critical"); // 6 of 8 groups at zero
  assert.equal(severity({ reporting: 0, units: {} }, "A+"), "nodata");
});

test("nearest banks first", () => {
  const nashik = districts.find((d) => d.en === "Nashik").code;
  const nagpur = districts.find((d) => d.en === "Nagpur").code;
  const rows = findBanks({ banks: [bank("far", nagpur, { "B+": 50 }), bank("near", nashik, { "B+": 2 }), bank("none", nashik, {})], map, now },
    { group: "B+", from: { code: nashik } });
  assert.deepEqual(rows.map((r) => r.bank.id), ["near", "far"]);
  assert.equal(rows[0].km, 0);
});
