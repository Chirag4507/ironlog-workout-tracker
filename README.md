# IronLog — Simple Gym Workout Tracker

A fast, beginner-friendly gym workout tracking web app built with **HTML5**, **CSS3**, **JavaScript**, **XML (XSD, DTD, XSLT, XPath)**, **PHP**, and **SQL (MySQL / SQLite)**.

**Live Demo:** https://ironlog-workout-tracker-ochre.vercel.app

## Highlights
- **Fast Gym-Floor Logging** — Sticky workout header (`timer`, `sets done`, `Finish & Save`), thumb-friendly **`−` / `+` steppers** for weight (`±2.5 kg` / `±5 lb`) and reps (`±1`), clean 4-column set rows with zero horizontal scrolling, and collapsible optional title/date/notes.
- **Auto Rest Timer** — Checking off a set (`✓`) automatically starts the rest timer with 1-tap **`−15s`**, **`+30s`**, **`60s`**, **`90s`**, **`2m`**, **`Pause`**, and **`Skip`** controls (plus Web Audio chime).
- **Beginner-Friendly & Clutter-Free** — Starts completely fresh with **zero fake sample workouts** and 6 everyday tabs: **`Home`**, **`Workout`**, **`Routines`**, **`History`**, **`Exercises`**, **`Tools`** (responsive mobile bottom bar included).
- **6 Ready-Made Routines & 35 Exercises** — Parsed live from `data/workout_templates.xml` and `data/exercises.xml` (`DOMParser` + `XPath`), with custom routine & exercise creation and 1-tap **`↺ Repeat`**.
- **Gym Tools** — Body weight log & SVG trend chart, **1RM Calculator**, visual **Barbell Plate Calculator** (`kg` & `lb` auto-conversion), and Personal Records table.
- **Data & Export Hub (`<>` icon)** — Live syntax-highlighted **XML / XSD / DTD / XSLT** viewer, **XML Export**, **CSV Export**, in-app **XSLT HTML Report Preview** modal, drag-and-drop **XML Import**, and **`database/schema.sql`** inspector.
- **Dark & Light Themes** — Sleek black/gray/white theme with obsidian maroon (`#240b06`), crimson (`#6a170d`), racing red (`#b32a1e`), and fiery orange (`#d55b30`) accents.

## Tech Stack
| Layer | Files |
|---|---|
| **HTML5** | `index.html` |
| **CSS3** | `css/styles.css` (Grid, Flexbox, custom properties, Dark/Light themes) |
| **JavaScript** | `js/app.js`, `js/api.js`, `js/xml-service.js`, `js/charts.js` |
| **XML / XSD / DTD / XSLT** | `data/exercises.xml`, `data/exercises.xsd`, `data/workout_templates.xml`, `data/workouts_export.dtd`, `data/workout_report.xsl` |
| **PHP Backend** | `api/config.php`, `api/helpers.php`, `api/init_db.php`, `api/auth.php`, `api/exercises.php`, `api/workouts.php`, `api/templates.php`, `api/metrics.php`, `api/stats.php`, `api/xml_io.php` |
| **SQL Database** | `database/schema.sql` (MySQL 8 / MariaDB), `database/seed.sql`, `database/queries.sql` |
| **Local Preview Server** | `server.py` (zero-dependency Python + SQLite mirror of `api/*.php`) |
| **Static Deploy Config** | `vercel.json` |

## Quick Start

### Option 1: Instant Local Preview (Python + SQLite)
```bash
python3 server.py
```
Open `http://127.0.0.1:8080`. It creates `database/gym_tracker.db` and loads the exercises and routines from `data/*.xml`.

### Option 2: PHP + MySQL (XAMPP / MAMP / LAMP)
1. Copy this folder into your web root (e.g. `htdocs/ironlog`).
2. Start **Apache** and **MySQL**.
3. Import `database/schema.sql` via phpMyAdmin (or run `mysql -u root -p < database/schema.sql`).
4. Optionally adjust credentials in `api/config.php`.
5. Visit `http://localhost/ironlog/api/init_db.php` once to initialize tables from `data/*.xml`.
6. Open `http://localhost/ironlog/`.

### Option 3: Static Hosting (Vercel)
Hosted directly from `index.html`, `css/`, `js/`, `data/`, `database/`, and `vercel.json`. Automatically falls back to browser `localStorage` + XML assets (`Saved on Device`) when PHP/MySQL is not present.
