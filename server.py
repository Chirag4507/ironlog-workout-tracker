#!/usr/bin/env python3
"""
IronLog Zero-Dependency Local Preview Server (Python + SQLite + XML)

Mirrors the PHP/MySQL REST API (api/*.php) so the application runs immediately
on machines without PHP/MySQL installed while still using a real SQL database
(database/gym_tracker.db) and real XML files (data/*.xml).

Usage:
    python3 server.py          # starts on http://127.0.0.1:8080
    python3 server.py 9000     # starts on custom port
"""

import datetime
import hashlib
import json
import mimetypes
import os
import re
import sqlite3
import sys
import urllib.parse
import uuid
import xml.dom.minidom
import xml.etree.ElementTree as ET
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(ROOT_DIR, "database", "gym_tracker.db")
EXERCISES_XML = os.path.join(ROOT_DIR, "data", "exercises.xml")
TEMPLATES_XML = os.path.join(ROOT_DIR, "data", "workout_templates.xml")


def estimate_1rm(weight, reps):
    try:
        w = float(weight or 0)
        r = int(reps or 0)
    except (ValueError, TypeError):
        return 0.0
    if w <= 0 or r <= 0:
        return 0.0
    if r == 1:
        return round(w, 2)
    return round(w * (1.0 + r / 30.0), 2)


def get_conn():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            unit_pref TEXT NOT NULL DEFAULT 'kg',
            weekly_goal INTEGER NOT NULL DEFAULT 4,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS exercises (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            equipment TEXT NOT NULL DEFAULT 'Barbell',
            difficulty TEXT NOT NULL DEFAULT 'Intermediate',
            primary_muscles TEXT NOT NULL,
            secondary_muscles TEXT DEFAULT '',
            instructions TEXT DEFAULT '',
            default_sets INTEGER NOT NULL DEFAULT 3,
            default_reps TEXT NOT NULL DEFAULT '8-12',
            is_custom INTEGER NOT NULL DEFAULT 0,
            user_id INTEGER NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS workout_templates (
            id TEXT PRIMARY KEY,
            user_id INTEGER NULL,
            name TEXT NOT NULL,
            focus TEXT NOT NULL DEFAULT 'General Strength',
            estimated_minutes INTEGER NOT NULL DEFAULT 45,
            difficulty TEXT NOT NULL DEFAULT 'Intermediate',
            description TEXT DEFAULT '',
            is_custom INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS template_exercises (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            template_id TEXT NOT NULL,
            exercise_id TEXT NOT NULL,
            sort_order INTEGER NOT NULL DEFAULT 1,
            target_sets INTEGER NOT NULL DEFAULT 3,
            target_reps TEXT NOT NULL DEFAULT '8-12',
            rest_seconds INTEGER NOT NULL DEFAULT 90,
            FOREIGN KEY (template_id) REFERENCES workout_templates(id) ON DELETE CASCADE,
            FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS workouts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL DEFAULT 1,
            template_id TEXT NULL,
            title TEXT NOT NULL,
            workout_date TEXT NOT NULL,
            duration_minutes INTEGER NOT NULL DEFAULT 45,
            total_volume REAL NOT NULL DEFAULT 0,
            total_sets INTEGER NOT NULL DEFAULT 0,
            notes TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS workout_sets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            workout_id INTEGER NOT NULL,
            exercise_id TEXT NOT NULL,
            set_number INTEGER NOT NULL,
            set_type TEXT NOT NULL DEFAULT 'normal',
            weight REAL NOT NULL DEFAULT 0,
            reps INTEGER NOT NULL DEFAULT 0,
            rpe REAL NULL,
            completed INTEGER NOT NULL DEFAULT 1,
            estimated_1rm REAL NOT NULL DEFAULT 0,
            FOREIGN KEY (workout_id) REFERENCES workouts(id) ON DELETE CASCADE,
            FOREIGN KEY (exercise_id) REFERENCES exercises(id) ON DELETE RESTRICT
        );
        CREATE TABLE IF NOT EXISTS body_metrics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL DEFAULT 1,
            metric_date TEXT NOT NULL,
            body_weight REAL NULL,
            body_fat REAL NULL,
            chest_cm REAL NULL,
            waist_cm REAL NULL,
            arms_cm REAL NULL,
            thighs_cm REAL NULL,
            notes TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        """
    )

    # Default user
    if cur.execute("SELECT COUNT(*) FROM users WHERE id = 1").fetchone()[0] == 0:
        pw = hashlib.sha256(b"password123").hexdigest()
        cur.execute(
            "INSERT INTO users (id, name, email, password_hash, unit_pref, weekly_goal) VALUES (1, ?, ?, ?, 'kg', 4)",
            ("Alex Rivera", "demo@ironlog.local", pw),
        )

    # Seed exercises from data/exercises.xml
    if os.path.exists(EXERCISES_XML):
        tree = ET.parse(EXERCISES_XML)
        root = tree.getroot()
        for ex in root.findall("exercise"):
            cur.execute(
                """
                INSERT OR IGNORE INTO exercises
                (id, name, category, equipment, difficulty, primary_muscles, secondary_muscles,
                 instructions, default_sets, default_reps, is_custom)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                """,
                (
                    ex.attrib.get("id", ""),
                    (ex.findtext("name") or "").strip(),
                    ex.attrib.get("category", "Chest"),
                    (ex.findtext("equipment") or "Barbell").strip(),
                    (ex.findtext("difficulty") or "Intermediate").strip(),
                    (ex.findtext("primaryMuscles") or "").strip(),
                    (ex.findtext("secondaryMuscles") or "").strip(),
                    (ex.findtext("instructions") or "").strip(),
                    int(ex.findtext("defaultSets") or 3),
                    (ex.findtext("defaultReps") or "8-12").strip(),
                ),
            )

    # Seed templates from data/workout_templates.xml
    if os.path.exists(TEMPLATES_XML):
        tree = ET.parse(TEMPLATES_XML)
        root = tree.getroot()
        for tpl in root.findall("template"):
            tpl_id = tpl.attrib.get("id", "")
            if cur.execute("SELECT COUNT(*) FROM workout_templates WHERE id = ?", (tpl_id,)).fetchone()[0] == 0:
                cur.execute(
                    """
                    INSERT INTO workout_templates
                    (id, user_id, name, focus, estimated_minutes, difficulty, description, is_custom)
                    VALUES (?, NULL, ?, ?, ?, ?, ?, 0)
                    """,
                    (
                        tpl_id,
                        (tpl.findtext("name") or "").strip(),
                        (tpl.findtext("focus") or "General Strength").strip(),
                        int(tpl.findtext("estimatedMinutes") or 45),
                        (tpl.findtext("difficulty") or "Intermediate").strip(),
                        (tpl.findtext("description") or "").strip(),
                    ),
                )
                ex_parent = tpl.find("exercises")
                if ex_parent is not None:
                    for order, item in enumerate(ex_parent.findall("item"), start=1):
                        cur.execute(
                            """
                            INSERT INTO template_exercises
                            (template_id, exercise_id, sort_order, target_sets, target_reps, rest_seconds)
                            VALUES (?, ?, ?, ?, ?, ?)
                            """,
                            (
                                tpl_id,
                                item.attrib.get("exerciseId", ""),
                                order,
                                int(item.attrib.get("sets") or 3),
                                item.attrib.get("reps", "8-12"),
                                int(item.attrib.get("restSeconds") or 90),
                            ),
                        )

    # Seed 6 weeks of progressive workouts if empty
    today = datetime.date.today()
    if cur.execute("SELECT COUNT(*) FROM workouts").fetchone()[0] == 0:
        samples = [
            ("push-hypertrophy", "Push Day — Strength & Hypertrophy", 42, 53, "Baseline push block. Focused on tight arch and controlled eccentric.", [
                ("bench-press", [(72.5, 8, 7.5), (77.5, 6, 8.0), (77.5, 6, 8.5)]),
                ("incline-db-press", [(24, 10, 7.5), (26, 9, 8.0), (26, 8, 8.5)]),
                ("overhead-press", [(42.5, 8, 7.5), (45, 6, 8.5), (45, 6, 8.5)]),
                ("lateral-raise", [(10, 12, 8.0), (10, 12, 8.5), (10, 12, 9.0)]),
            ]),
            ("pull-power", "Pull Day — Back & Biceps", 40, 50, "Crisp rows and controlled pull-up negatives.", [
                ("barbell-row", [(62.5, 10, 7.5), (67.5, 8, 8.0), (67.5, 8, 8.5)]),
                ("pull-ups", [(0, 8, 8.0), (0, 8, 8.5), (0, 7, 9.0)]),
                ("seated-cable-row", [(52.5, 12, 8.0), (55, 10, 8.5), (55, 10, 9.0)]),
                ("barbell-curl", [(27.5, 12, 8.0), (30, 10, 8.5), (30, 10, 9.0)]),
            ]),
            ("leg-strength", "Leg Day — Squat & Hinge", 38, 60, "Strong depth on squats; calves cramping slightly.", [
                ("back-squat", [(87.5, 6, 7.5), (92.5, 6, 8.0), (92.5, 5, 8.5)]),
                ("rdl", [(77.5, 10, 7.5), (82.5, 8, 8.0), (82.5, 8, 8.5)]),
                ("leg-press", [(135, 12, 8.0), (145, 12, 8.5), (145, 10, 9.0)]),
                ("standing-calf-raise", [(55, 15, 8.0), (60, 14, 8.5), (60, 14, 9.0)]),
            ]),
            ("push-hypertrophy", "Push Day — Strength & Hypertrophy", 34, 55, "Added 2.5 kg to bench working sets.", [
                ("bench-press", [(75, 8, 7.5), (80, 6, 8.0), (80, 6, 8.5)]),
                ("incline-db-press", [(26, 10, 7.5), (26, 10, 8.0), (26, 9, 8.5)]),
                ("overhead-press", [(45, 8, 7.5), (47.5, 6, 8.5), (47.5, 6, 9.0)]),
                ("tricep-pushdown", [(22.5, 14, 8.0), (25, 12, 8.5), (25, 12, 9.0)]),
            ]),
            ("pull-power", "Pull Day — Back & Biceps", 32, 52, "Lat squeeze felt awesome on seated rows.", [
                ("barbell-row", [(65, 10, 7.5), (70, 8, 8.0), (70, 8, 8.5)]),
                ("pull-ups", [(0, 9, 8.0), (0, 8, 8.5), (0, 8, 9.0)]),
                ("face-pull", [(17.5, 16, 7.5), (20, 15, 8.0), (20, 15, 8.5)]),
                ("hammer-curl", [(12, 12, 8.0), (14, 10, 8.5), (14, 10, 9.0)]),
            ]),
            ("leg-strength", "Leg Day — Squat & Hinge", 29, 63, "Great energy, bumped RDL weight.", [
                ("back-squat", [(90, 6, 7.5), (95, 6, 8.0), (95, 6, 8.5)]),
                ("rdl", [(80, 10, 7.5), (85, 8, 8.0), (85, 8, 8.5)]),
                ("leg-press", [(140, 12, 8.0), (150, 12, 8.5), (150, 11, 9.0)]),
                ("leg-curl", [(37.5, 14, 8.0), (40, 12, 8.5), (40, 12, 9.0)]),
            ]),
            ("core-conditioning", "Core & Metabolic Conditioning", 25, 36, "Fast-paced conditioning finisher.", [
                ("kettlebell-swing", [(20, 18, 7.5), (20, 18, 8.0), (24, 15, 8.5)]),
                ("hanging-leg-raise", [(0, 12, 8.0), (0, 12, 8.5), (0, 10, 9.0)]),
                ("cable-crunch", [(30, 15, 8.0), (32.5, 14, 8.5), (32.5, 12, 9.0)]),
            ]),
            ("push-hypertrophy", "Push Day — Strength & Hypertrophy", 21, 56, "Cleanest incline dumbbell press session yet.", [
                ("bench-press", [(77.5, 8, 8.0), (82.5, 6, 8.5), (82.5, 6, 8.5)]),
                ("incline-db-press", [(28, 10, 8.0), (28, 9, 8.5), (28, 9, 9.0)]),
                ("overhead-press", [(47.5, 8, 8.0), (50, 6, 8.5), (50, 6, 9.0)]),
                ("lateral-raise", [(10, 15, 8.0), (12, 12, 8.5), (12, 12, 9.0)]),
            ]),
            ("pull-power", "Pull Day — Back & Biceps", 18, 54, "Added 2.5 kg plate to weighted pull-ups!", [
                ("barbell-row", [(70, 10, 8.0), (75, 8, 8.5), (75, 8, 8.5)]),
                ("pull-ups", [(2.5, 8, 8.0), (2.5, 8, 8.5), (2.5, 7, 9.0)]),
                ("seated-cable-row", [(60, 12, 8.0), (62.5, 10, 8.5), (62.5, 10, 9.0)]),
                ("barbell-curl", [(30, 12, 8.0), (32.5, 10, 8.5), (32.5, 10, 9.0)]),
            ]),
            ("leg-strength", "Leg Day — Squat & Hinge", 14, 62, "Squat moved smoothly; 100 kg felt solid.", [
                ("back-squat", [(95, 6, 8.0), (100, 5, 8.5), (100, 5, 8.5)]),
                ("rdl", [(85, 10, 8.0), (90, 8, 8.5), (90, 8, 9.0)]),
                ("leg-press", [(150, 12, 8.0), (160, 12, 8.5), (160, 10, 9.0)]),
                ("standing-calf-raise", [(65, 15, 8.0), (70, 14, 8.5), (70, 14, 9.0)]),
            ]),
            ("upper-foundation", "Upper Body Athletic", 10, 49, "High-tempo upper session before travel.", [
                ("incline-db-press", [(28, 10, 7.5), (30, 9, 8.5), (30, 8, 8.5)]),
                ("lat-pulldown", [(60, 12, 8.0), (65, 10, 8.5), (65, 10, 9.0)]),
                ("db-shoulder-press", [(22, 10, 8.0), (22, 10, 8.5), (22, 9, 9.0)]),
                ("skull-crusher", [(27.5, 12, 8.0), (30, 10, 8.5), (30, 10, 9.0)]),
            ]),
            ("leg-strength", "Leg Day — Squat & Hinge", 6, 61, "New Squat PR: 105 kg x 5!", [
                ("back-squat", [(95, 6, 8.0), (100, 5, 8.5), (105, 5, 9.0)]),
                ("rdl", [(85, 10, 8.0), (92.5, 8, 8.5), (92.5, 8, 9.0)]),
                ("leg-press", [(155, 12, 8.0), (165, 12, 8.5), (165, 10, 9.0)]),
                ("leg-curl", [(42.5, 14, 8.0), (45, 12, 8.5), (45, 12, 9.0)]),
            ]),
            ("push-hypertrophy", "Push Day — Strength & Hypertrophy", 3, 57, "Bench hit 87.5 kg x 6 cleanly. Great pump.", [
                ("bench-press", [(82.5, 7, 8.0), (87.5, 6, 8.5), (87.5, 6, 9.0)]),
                ("incline-db-press", [(30, 10, 8.0), (30, 9, 8.5), (30, 9, 9.0)]),
                ("overhead-press", [(50, 8, 8.0), (52.5, 6, 8.5), (52.5, 6, 9.0)]),
                ("cable-fly", [(15, 14, 8.0), (17.5, 12, 8.5), (17.5, 12, 9.0)]),
            ]),
            ("pull-power", "Pull Day — Back & Biceps", 1, 53, "Curl PR on final set and weighted pull-ups +5 kg!", [
                ("barbell-row", [(72.5, 10, 8.0), (77.5, 8, 8.5), (77.5, 8, 9.0)]),
                ("pull-ups", [(5, 8, 8.0), (5, 8, 8.5), (5, 7, 9.0)]),
                ("seated-cable-row", [(62.5, 12, 8.0), (65, 10, 8.5), (65, 10, 9.0)]),
                ("barbell-curl", [(32.5, 12, 8.0), (35, 10, 8.5), (35, 10, 9.0)]),
            ]),
        ]
        for tpl_id, title, days_ago, dur, notes, ex_list in samples:
            w_date = (today - datetime.timedelta(days=days_ago)).isoformat()
            total_vol = sum(w * r for _, sets in ex_list for w, r, _ in sets)
            total_sets = sum(len(sets) for _, sets in ex_list)
            cur.execute(
                """
                INSERT INTO workouts
                (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?)
                """,
                (tpl_id, title, w_date, dur, round(total_vol, 2), total_sets, notes),
            )
            w_id = cur.lastrowid
            for ex_id, sets in ex_list:
                for num, (wt, rp, rpe) in enumerate(sets, start=1):
                    cur.execute(
                        """
                        INSERT INTO workout_sets
                        (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm)
                        VALUES (?, ?, ?, 'normal', ?, ?, ?, 1, ?)
                        """,
                        (w_id, ex_id, num, wt, rp, rpe, estimate_1rm(wt, rp)),
                    )

    # Seed body metrics if empty
    if cur.execute("SELECT COUNT(*) FROM body_metrics").fetchone()[0] == 0:
        metrics = [
            (42, 78.6, 16.4, 99.0, 83.2, 35.1, 57.5, "Baseline check-in"),
            (35, 78.3, 16.1, 99.2, 82.8, 35.2, 57.6, "Morning weigh-in"),
            (28, 78.0, 15.8, 99.5, 82.3, 35.4, 57.8, "Strength climbing steadily"),
            (21, 77.7, 15.5, 99.8, 81.9, 35.5, 58.0, "Lean mass looks fuller"),
            (14, 77.4, 15.2, 100.0, 81.5, 35.7, 58.2, "Consistent 4x/week split"),
            (7, 77.2, 14.9, 100.3, 81.1, 35.9, 58.4, "Waist down over 2 cm"),
            (1, 76.9, 14.7, 100.6, 80.8, 36.1, 58.6, "Best conditioning so far"),
        ]
        for days_ago, bw, bf, ch, wa, ar, th, note in metrics:
            m_date = (today - datetime.timedelta(days=days_ago)).isoformat()
            cur.execute(
                """
                INSERT INTO body_metrics
                (user_id, metric_date, body_weight, body_fat, chest_cm, waist_cm, arms_cm, thighs_cm, notes)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (m_date, bw, bf, ch, wa, ar, th, note),
            )

    conn.commit()
    conn.close()


def fetch_workouts(conn, uid=1, single_id=None):
    if single_id is not None:
        rows = conn.execute(
            "SELECT * FROM workouts WHERE user_id = ? AND id = ?", (uid, single_id)
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT * FROM workouts WHERE user_id = ? ORDER BY workout_date DESC, id DESC",
            (uid,),
        ).fetchall()
    result = []
    for w in rows:
        sets = conn.execute(
            """
            SELECT ws.*, e.name AS exercise_name, e.category
            FROM workout_sets ws
            JOIN exercises e ON e.id = ws.exercise_id
            WHERE ws.workout_id = ?
            ORDER BY ws.id ASC
            """,
            (w["id"],),
        ).fetchall()
        grouped = {}
        order = []
        for s in sets:
            eid = s["exercise_id"]
            if eid not in grouped:
                grouped[eid] = {
                    "exercise_id": eid,
                    "exercise_name": s["exercise_name"],
                    "category": s["category"],
                    "sets": [],
                }
                order.append(eid)
            grouped[eid]["sets"].append(
                {
                    "id": s["id"],
                    "set_number": s["set_number"],
                    "set_type": s["set_type"],
                    "weight": float(s["weight"]),
                    "reps": int(s["reps"]),
                    "rpe": float(s["rpe"]) if s["rpe"] is not None else None,
                    "completed": bool(s["completed"]),
                    "estimated_1rm": float(s["estimated_1rm"]),
                }
            )
        item = dict(w)
        item["total_volume"] = float(item["total_volume"])
        item["exercises"] = [grouped[k] for k in order]
        result.append(item)
    return result


def build_workouts_xml(conn, uid=1, single_id=None):
    u_row = conn.execute("SELECT unit_pref FROM users WHERE id = ?", (uid,)).fetchone()
    unit = u_row["unit_pref"] if u_row else "kg"
    workouts = fetch_workouts(conn, uid, single_id)
    total_vol = round(sum(w["total_volume"] for w in workouts), 2)

    root = ET.Element(
        "workoutLog",
        {
            "version": "1.0",
            "exportedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        },
    )
    meta = ET.SubElement(root, "metadata")
    ET.SubElement(meta, "app").text = "IronLog"
    ET.SubElement(meta, "unit").text = unit
    ET.SubElement(meta, "totalWorkouts").text = str(len(workouts))
    ET.SubElement(meta, "totalVolume").text = str(total_vol)

    list_el = ET.SubElement(root, "workouts")
    for w in workouts:
        attrs = {"id": str(w["id"])}
        if w.get("template_id"):
            attrs["templateId"] = str(w["template_id"])
        w_el = ET.SubElement(list_el, "workout", attrs)
        ET.SubElement(w_el, "title").text = w["title"]
        ET.SubElement(w_el, "date").text = w["workout_date"]
        ET.SubElement(w_el, "durationMinutes").text = str(w["duration_minutes"])
        ET.SubElement(w_el, "totalVolume").text = str(round(w["total_volume"], 2))
        if w.get("notes"):
            ET.SubElement(w_el, "notes").text = w["notes"]
        exs_el = ET.SubElement(w_el, "exercises")
        for ex in w["exercises"]:
            ex_el = ET.SubElement(
                exs_el,
                "exercise",
                {
                    "id": ex["exercise_id"],
                    "name": ex["exercise_name"],
                    "category": ex["category"],
                },
            )
            for s in ex["sets"]:
                s_attrs = {
                    "number": str(s["set_number"]),
                    "type": s["set_type"],
                    "weight": str(s["weight"]),
                    "reps": str(s["reps"]),
                    "completed": "1" if s["completed"] else "0",
                }
                if s["rpe"] is not None:
                    s_attrs["rpe"] = str(s["rpe"])
                ET.SubElement(ex_el, "set", s_attrs)

    raw = ET.tostring(root, encoding="utf-8")
    pretty = xml.dom.minidom.parseString(raw).toprettyxml(indent="  ", encoding="UTF-8")
    text = pretty.decode("utf-8")
    lines = text.splitlines()
    lines.insert(1, '<?xml-stylesheet type="text/xsl" href="../data/workout_report.xsl"?>')
    return "\n".join(lines)


class IronLogHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def log_message(self, format, *args):
        sys.stderr.write("[IronLog] %s\n" % (format % args))

    def _send_json(self, data, status=200):
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_xml(self, xml_text, status=200, filename=None):
        body = xml_text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/xml; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        return self.rfile.read(length).decode("utf-8") if length > 0 else ""

    def _read_json(self):
        raw = self._read_body()
        if not raw:
            return {}
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _route_api(self, path, qs):
        endpoint = path.replace("/api/", "", 1).replace(".php", "").strip("/")
        conn = get_conn()
        uid = 1
        engine = "SQLite SQL (Live Preview)"

        try:
            # --- AUTH / PROFILE ---
            if endpoint == "auth":
                if self.command == "GET":
                    u = conn.execute(
                        "SELECT id, name, email, unit_pref, weekly_goal, created_at FROM users WHERE id = ?",
                        (uid,),
                    ).fetchone()
                    return self._send_json(
                        {
                            "authenticated": False,
                            "engine": engine,
                            "driver": "sqlite",
                            "user": dict(u) if u else {"id": 1, "name": "Alex Rivera", "email": "demo@ironlog.local", "unit_pref": "kg", "weekly_goal": 4},
                        }
                    )
                body = self._read_json()
                action = (qs.get("action") or [""])[0]
                if self.command in ("PUT", "POST") and action in ("", "preferences"):
                    unit = "lb" if body.get("unit_pref") == "lb" else "kg"
                    goal = max(1, min(14, int(body.get("weekly_goal") or 4)))
                    name = (body.get("name") or "").strip()
                    if name:
                        conn.execute("UPDATE users SET name = ?, unit_pref = ?, weekly_goal = ? WHERE id = ?", (name, unit, goal, uid))
                    else:
                        conn.execute("UPDATE users SET unit_pref = ?, weekly_goal = ? WHERE id = ?", (unit, goal, uid))
                    conn.commit()
                    return self._send_json({"ok": True, "unit_pref": unit, "weekly_goal": goal})
                return self._send_json({"error": "Full user auth requires PHP session hosting."}, 400)

            # --- INIT DB ---
            if endpoint == "init_db":
                init_db()
                return self._send_json({"ok": True, "engine": engine, "driver": "sqlite"})

            # --- EXERCISES ---
            if endpoint == "exercises":
                if self.command == "GET":
                    hist_for = (qs.get("history_for") or [""])[0].strip()
                    if hist_for:
                        rows = conn.execute(
                            """
                            SELECT w.workout_date AS date, w.title,
                                   MAX(ws.weight) AS max_weight,
                                   MAX(ws.estimated_1rm) AS est_1rm,
                                   ROUND(SUM(ws.weight * ws.reps), 2) AS volume,
                                   COUNT(ws.id) AS sets
                            FROM workout_sets ws
                            JOIN workouts w ON w.id = ws.workout_id
                            WHERE w.user_id = ? AND ws.exercise_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
                            GROUP BY w.id, w.workout_date, w.title
                            ORDER BY w.workout_date ASC
                            """,
                            (uid, hist_for),
                        ).fetchall()
                        return self._send_json({"history": [dict(r) for r in rows]})

                    cat = (qs.get("category") or [""])[0].strip()
                    q = (qs.get("q") or [""])[0].strip().lower()
                    fmt = (qs.get("format") or ["json"])[0].lower()
                    sql = "SELECT * FROM exercises WHERE (is_custom = 0 OR user_id = ?)"
                    params = [uid]
                    if cat and cat != "All":
                        sql += " AND category = ?"
                        params.append(cat)
                    if q:
                        sql += " AND (LOWER(name) LIKE ? OR LOWER(primary_muscles) LIKE ? OR LOWER(equipment) LIKE ?)"
                        like = f"%{q}%"
                        params.extend([like, like, like])
                    sql += " ORDER BY category ASC, name ASC"
                    rows = [dict(r) for r in conn.execute(sql, params).fetchall()]

                    if fmt == "xml":
                        root = ET.Element("exerciseLibrary", {"version": "1.0", "updated": datetime.date.today().isoformat()})
                        for r in rows:
                            el = ET.SubElement(root, "exercise", {"id": r["id"], "category": r["category"]})
                            ET.SubElement(el, "name").text = r["name"]
                            ET.SubElement(el, "equipment").text = r["equipment"]
                            ET.SubElement(el, "difficulty").text = r["difficulty"]
                            ET.SubElement(el, "primaryMuscles").text = r["primary_muscles"]
                            ET.SubElement(el, "secondaryMuscles").text = r["secondary_muscles"] or ""
                            ET.SubElement(el, "defaultSets").text = str(r["default_sets"])
                            ET.SubElement(el, "defaultReps").text = r["default_reps"]
                            ET.SubElement(el, "instructions").text = r["instructions"] or ""
                        pretty = xml.dom.minidom.parseString(ET.tostring(root, encoding="utf-8")).toprettyxml(indent="  ", encoding="UTF-8")
                        return self._send_xml(pretty.decode("utf-8"))
                    return self._send_json({"exercises": rows, "engine": engine})

                if self.command == "POST":
                    body = self._read_json()
                    name = (body.get("name") or "").strip()
                    if not name:
                        return self._send_json({"error": "Exercise name is required."}, 400)
                    ex_id = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") + "-" + uuid.uuid4().hex[:4]
                    conn.execute(
                        """
                        INSERT INTO exercises
                        (id, name, category, equipment, difficulty, primary_muscles, secondary_muscles,
                         instructions, default_sets, default_reps, is_custom, user_id)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                        """,
                        (
                            ex_id,
                            name,
                            body.get("category", "Chest"),
                            body.get("equipment", "Dumbbell"),
                            body.get("difficulty", "Intermediate"),
                            body.get("primary_muscles") or body.get("category", "Chest"),
                            body.get("secondary_muscles", ""),
                            body.get("instructions", ""),
                            max(1, int(body.get("default_sets") or 3)),
                            body.get("default_reps", "8-12"),
                            uid,
                        ),
                    )
                    conn.commit()
                    return self._send_json({"ok": True, "id": ex_id}, 201)

                if self.command == "DELETE":
                    ex_id = (qs.get("id") or [""])[0]
                    cur = conn.execute("DELETE FROM exercises WHERE id = ? AND is_custom = 1 AND user_id = ?", (ex_id, uid))
                    conn.commit()
                    return self._send_json({"ok": True, "deleted": cur.rowcount})

            # --- WORKOUTS ---
            if endpoint == "workouts":
                if self.command == "GET":
                    single_id = (qs.get("id") or [None])[0]
                    if single_id:
                        res = fetch_workouts(conn, uid, int(single_id))
                        if not res:
                            return self._send_json({"error": "Workout not found"}, 404)
                        return self._send_json({"workout": res[0]})
                    return self._send_json({"workouts": fetch_workouts(conn, uid), "engine": engine})

                if self.command in ("POST", "PUT"):
                    body = self._read_json()
                    title = (body.get("title") or "Workout Session").strip()
                    w_date = (body.get("workout_date") or datetime.date.today().isoformat()).strip()
                    dur = max(1, int(body.get("duration_minutes") or 45))
                    notes = (body.get("notes") or "").strip()
                    tpl_id = body.get("template_id") or None
                    exercises = body.get("exercises") or []

                    total_vol = 0.0
                    total_sets = 0
                    for ex in exercises:
                        for s in ex.get("sets") or []:
                            done = s.get("completed", True)
                            s_type = s.get("set_type", "normal")
                            wt = max(0.0, float(s.get("weight") or 0))
                            rp = max(0, int(s.get("reps") or 0))
                            if done and rp > 0:
                                total_sets += 1
                                if s_type != "warmup":
                                    total_vol += wt * rp

                    if self.command == "PUT" and body.get("id"):
                        w_id = int(body["id"])
                        conn.execute(
                            """
                            UPDATE workouts SET template_id=?, title=?, workout_date=?, duration_minutes=?,
                            total_volume=?, total_sets=?, notes=? WHERE id=? AND user_id=?
                            """,
                            (tpl_id, title, w_date, dur, round(total_vol, 2), total_sets, notes, w_id, uid),
                        )
                        conn.execute("DELETE FROM workout_sets WHERE workout_id = ?", (w_id,))
                    else:
                        cur = conn.execute(
                            """
                            INSERT INTO workouts (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (uid, tpl_id, title, w_date, dur, round(total_vol, 2), total_sets, notes),
                        )
                        w_id = cur.lastrowid

                    for ex in exercises:
                        ex_id = (ex.get("exercise_id") or "").strip()
                        if not ex_id:
                            continue
                        for num, s in enumerate(ex.get("sets") or [], start=1):
                            wt = max(0.0, float(s.get("weight") or 0))
                            rp = max(0, int(s.get("reps") or 0))
                            rpe_raw = s.get("rpe")
                            rpe = float(rpe_raw) if rpe_raw not in (None, "") else None
                            s_type = s.get("set_type", "normal")
                            if s_type not in ("normal", "warmup", "drop", "failure"):
                                s_type = "normal"
                            done = 1 if s.get("completed", True) else 0
                            conn.execute(
                                """
                                INSERT INTO workout_sets
                                (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                                """,
                                (w_id, ex_id, num, s_type, wt, rp, rpe, done, estimate_1rm(wt, rp)),
                            )
                    conn.commit()
                    saved = fetch_workouts(conn, uid, w_id)
                    return self._send_json({"ok": True, "workout": saved[0] if saved else None}, 201 if self.command == "POST" else 200)

                if self.command == "DELETE":
                    w_id = int((qs.get("id") or [0])[0])
                    cur = conn.execute("DELETE FROM workouts WHERE id = ? AND user_id = ?", (w_id, uid))
                    conn.commit()
                    return self._send_json({"ok": True, "deleted": cur.rowcount})

            # --- TEMPLATES ---
            if endpoint == "templates":
                if self.command == "GET":
                    tpls = [
                        dict(r)
                        for r in conn.execute(
                            "SELECT * FROM workout_templates WHERE (is_custom = 0 OR user_id = ?) ORDER BY is_custom ASC, name ASC",
                            (uid,),
                        ).fetchall()
                    ]
                    for t in tpls:
                        items = conn.execute(
                            """
                            SELECT te.exercise_id, te.target_sets, te.target_reps, te.rest_seconds, te.sort_order,
                                   e.name AS exercise_name, e.category, e.equipment
                            FROM template_exercises te
                            JOIN exercises e ON e.id = te.exercise_id
                            WHERE te.template_id = ?
                            ORDER BY te.sort_order ASC
                            """,
                            (t["id"],),
                        ).fetchall()
                        t["exercises"] = [dict(i) for i in items]
                    return self._send_json({"templates": tpls, "engine": engine})

                if self.command == "POST":
                    body = self._read_json()
                    name = (body.get("name") or "").strip()
                    if not name:
                        return self._send_json({"error": "Routine name is required."}, 400)
                    tpl_id = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") + "-" + uuid.uuid4().hex[:4]
                    conn.execute(
                        """
                        INSERT INTO workout_templates (id, user_id, name, focus, estimated_minutes, difficulty, description, is_custom)
                        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
                        """,
                        (
                            tpl_id,
                            uid,
                            name,
                            body.get("focus", "Custom Split"),
                            max(10, int(body.get("estimated_minutes") or 45)),
                            body.get("difficulty", "Intermediate"),
                            body.get("description", ""),
                        ),
                    )
                    for order, item in enumerate(body.get("exercises") or [], start=1):
                        if not item.get("exercise_id"):
                            continue
                        conn.execute(
                            """
                            INSERT INTO template_exercises (template_id, exercise_id, sort_order, target_sets, target_reps, rest_seconds)
                            VALUES (?, ?, ?, ?, ?, ?)
                            """,
                            (
                                tpl_id,
                                item["exercise_id"],
                                order,
                                max(1, int(item.get("target_sets") or 3)),
                                item.get("target_reps", "8-12"),
                                max(15, int(item.get("rest_seconds") or 90)),
                            ),
                        )
                    conn.commit()
                    return self._send_json({"ok": True, "id": tpl_id}, 201)

                if self.command == "DELETE":
                    tpl_id = (qs.get("id") or [""])[0]
                    cur = conn.execute("DELETE FROM workout_templates WHERE id = ? AND is_custom = 1 AND user_id = ?", (tpl_id, uid))
                    conn.commit()
                    return self._send_json({"ok": True, "deleted": cur.rowcount})

            # --- BODY METRICS ---
            if endpoint == "metrics":
                if self.command == "GET":
                    rows = [dict(r) for r in conn.execute("SELECT * FROM body_metrics WHERE user_id = ? ORDER BY metric_date ASC, id ASC", (uid,)).fetchall()]
                    return self._send_json({"metrics": rows, "engine": engine})
                if self.command == "POST":
                    body = self._read_json()
                    def num(k):
                        v = body.get(k)
                        return float(v) if v not in (None, "") else None
                    cur = conn.execute(
                        """
                        INSERT INTO body_metrics (user_id, metric_date, body_weight, body_fat, chest_cm, waist_cm, arms_cm, thighs_cm, notes)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            uid,
                            body.get("metric_date") or datetime.date.today().isoformat(),
                            num("body_weight"),
                            num("body_fat"),
                            num("chest_cm"),
                            num("waist_cm"),
                            num("arms_cm"),
                            num("thighs_cm"),
                            (body.get("notes") or "").strip(),
                        ),
                    )
                    conn.commit()
                    return self._send_json({"ok": True, "id": cur.lastrowid}, 201)
                if self.command == "DELETE":
                    mid = int((qs.get("id") or [0])[0])
                    cur = conn.execute("DELETE FROM body_metrics WHERE id = ? AND user_id = ?", (mid, uid))
                    conn.commit()
                    return self._send_json({"ok": True, "deleted": cur.rowcount})

            # --- STATS ---
            if endpoint == "stats":
                workouts = [dict(r) for r in conn.execute("SELECT id, title, workout_date, duration_minutes, total_volume, total_sets FROM workouts WHERE user_id = ? ORDER BY workout_date ASC", (uid,)).fetchall()]
                today = datetime.date.today()
                thirty_ago = (today - datetime.timedelta(days=30)).isoformat()
                week_start = (today - datetime.timedelta(days=today.weekday())).isoformat()

                total_vol = 0.0
                vol_30d = 0.0
                workouts_30d = 0
                workouts_week = 0
                dates = set()
                heatmap = {}
                for w in workouts:
                    d = w["workout_date"]
                    v = float(w["total_volume"])
                    total_vol += v
                    dates.add(d)
                    heatmap[d] = round(heatmap.get(d, 0.0) + v, 2)
                    if d >= thirty_ago:
                        workouts_30d += 1
                        vol_30d += v
                    if d >= week_start:
                        workouts_week += 1

                # Consecutive active weeks
                active_weeks = set()
                for d in dates:
                    dt = datetime.date.fromisoformat(d)
                    iso = dt.isocalendar()
                    active_weeks.add((iso[0], iso[1]))
                streak_weeks = 0
                wk_cur = today
                if (wk_cur.isocalendar()[0], wk_cur.isocalendar()[1]) not in active_weeks:
                    wk_cur -= datetime.timedelta(days=7)
                while (wk_cur.isocalendar()[0], wk_cur.isocalendar()[1]) in active_weeks:
                    streak_weeks += 1
                    wk_cur -= datetime.timedelta(days=7)

                muscle_split = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT e.category, COUNT(ws.id) AS sets, ROUND(SUM(ws.weight * ws.reps), 2) AS volume
                        FROM workout_sets ws
                        JOIN workouts w ON w.id = ws.workout_id
                        JOIN exercises e ON e.id = ws.exercise_id
                        WHERE w.user_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
                        GROUP BY e.category
                        ORDER BY volume DESC
                        """,
                        (uid,),
                    ).fetchall()
                ]
                prs = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT e.id AS exercise_id, e.name AS exercise_name, e.category,
                               MAX(ws.weight) AS max_weight,
                               ROUND(MAX(ws.estimated_1rm), 2) AS best_1rm,
                               ROUND(MAX(ws.weight * ws.reps), 2) AS best_set_volume,
                               COUNT(ws.id) AS total_sets_logged,
                               MAX(w.workout_date) AS last_performed
                        FROM workout_sets ws
                        JOIN workouts w ON w.id = ws.workout_id
                        JOIN exercises e ON e.id = ws.exercise_id
                        WHERE w.user_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
                        GROUP BY e.id, e.name, e.category
                        ORDER BY best_1rm DESC
                        """,
                        (uid,),
                    ).fetchall()
                ]

                weekly_trend = []
                monday = today - datetime.timedelta(days=today.weekday())
                for i in range(7, -1, -1):
                    s = monday - datetime.timedelta(weeks=i)
                    e = s + datetime.timedelta(days=6)
                    ss, es = s.isoformat(), e.isoformat()
                    vol = sum(float(w["total_volume"]) for w in workouts if ss <= w["workout_date"] <= es)
                    cnt = sum(1 for w in workouts if ss <= w["workout_date"] <= es)
                    weekly_trend.append({"label": s.strftime("%b %-d"), "volume": round(vol, 2), "sessions": cnt})

                counts = {}
                for tbl in ("users", "exercises", "workout_templates", "template_exercises", "workouts", "workout_sets", "body_metrics"):
                    counts[tbl] = conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0]

                return self._send_json(
                    {
                        "engine": engine,
                        "driver": "sqlite",
                        "summary": {
                            "total_workouts": len(workouts),
                            "workouts_30d": workouts_30d,
                            "workouts_this_week": workouts_week,
                            "total_volume": round(total_vol, 2),
                            "volume_30d": round(vol_30d, 2),
                            "streak_weeks": streak_weeks,
                            "pr_count": len(prs),
                        },
                        "weekly_trend": weekly_trend,
                        "muscle_split": muscle_split,
                        "personal_records": prs,
                        "heatmap": heatmap,
                        "table_counts": counts,
                    }
                )

            # --- XML IMPORT / EXPORT ---
            if endpoint == "xml_io":
                if self.command == "GET":
                    single_id = (qs.get("id") or [None])[0]
                    xml_text = build_workouts_xml(conn, uid, int(single_id) if single_id else None)
                    dl = (qs.get("download") or [""])[0]
                    fname = (f"ironlog-workout-{single_id}.xml" if single_id else "ironlog-workouts.xml") if dl else None
                    return self._send_xml(xml_text, 200, fname)

                if self.command == "POST":
                    raw = self._read_body()
                    try:
                        root = ET.fromstring(raw)
                    except ET.ParseError as exc:
                        return self._send_json({"error": f"Invalid XML document: {exc}"}, 400)

                    nodes = [root] if root.tag == "workout" else root.findall(".//workout")
                    imported = 0
                    for w in nodes:
                        title = (w.findtext("title") or "Imported Workout").strip()
                        w_date = (w.findtext("date") or datetime.date.today().isoformat()).strip()
                        dur = max(1, int(w.findtext("durationMinutes") or 45))
                        notes = (w.findtext("notes") or "").strip()
                        tpl_id = w.attrib.get("templateId") or None

                        total_vol = 0.0
                        total_sets = 0
                        ex_nodes = w.findall("./exercises/exercise")
                        for ex in ex_nodes:
                            for s in ex.findall("set"):
                                s_type = s.attrib.get("type", "normal")
                                wt = float(s.attrib.get("weight", 0))
                                rp = int(s.attrib.get("reps", 0))
                                done = s.attrib.get("completed", "1") not in ("0", "false")
                                if done and rp > 0:
                                    total_sets += 1
                                    if s_type != "warmup":
                                        total_vol += wt * rp

                        cur = conn.execute(
                            """
                            INSERT INTO workouts (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (uid, tpl_id, title, w_date, dur, round(total_vol, 2), total_sets, notes),
                        )
                        w_id = cur.lastrowid
                        for ex in ex_nodes:
                            ex_id = ex.attrib.get("id", "custom-ex")
                            ex_name = ex.attrib.get("name", ex_id)
                            ex_cat = ex.attrib.get("category", "Chest")
                            if conn.execute("SELECT COUNT(*) FROM exercises WHERE id = ?", (ex_id,)).fetchone()[0] == 0:
                                conn.execute(
                                    "INSERT INTO exercises (id, name, category, equipment, difficulty, primary_muscles, is_custom, user_id) VALUES (?, ?, ?, 'Other', 'Intermediate', ?, 1, ?)",
                                    (ex_id, ex_name, ex_cat, ex_cat, uid),
                                )
                            for num, s in enumerate(ex.findall("set"), start=1):
                                wt = max(0.0, float(s.attrib.get("weight", 0)))
                                rp = max(0, int(s.attrib.get("reps", 0)))
                                rpe_attr = s.attrib.get("rpe")
                                rpe = float(rpe_attr) if rpe_attr else None
                                s_type = s.attrib.get("type", "normal")
                                done = 1 if s.attrib.get("completed", "1") not in ("0", "false") else 0
                                conn.execute(
                                    """
                                    INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm)
                                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                                    """,
                                    (w_id, ex_id, num, s_type, wt, rp, rpe, done, estimate_1rm(wt, rp)),
                                )
                        imported += 1
                    conn.commit()
                    return self._send_json({"ok": True, "imported": imported})

            return self._send_json({"error": f"Unknown API endpoint: {endpoint}"}, 404)
        except Exception as exc:
            conn.rollback()
            return self._send_json({"error": str(exc)}, 500)
        finally:
            conn.close()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._route_api(parsed.path, urllib.parse.parse_qs(parsed.query))
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._route_api(parsed.path, urllib.parse.parse_qs(parsed.query))
        return self._send_json({"error": "Not found"}, 404)

    def do_PUT(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._route_api(parsed.path, urllib.parse.parse_qs(parsed.query))
        return self._send_json({"error": "Not found"}, 404)

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            return self._route_api(parsed.path, urllib.parse.parse_qs(parsed.query))
        return self._send_json({"error": "Not found"}, 404)


if __name__ == "__main__":
    mimetypes.add_type("application/xml", ".xml")
    mimetypes.add_type("application/xml", ".xsd")
    mimetypes.add_type("text/xsl", ".xsl")
    mimetypes.add_type("text/plain", ".dtd")
    mimetypes.add_type("text/plain", ".sql")

    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", port), IronLogHandler)
    print(f"IronLog server running at http://127.0.0.1:{port}  (SQLite: {DB_PATH})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down IronLog server.")
        server.server_close()
