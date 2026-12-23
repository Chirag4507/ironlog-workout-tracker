-- IronLog Gym Workout Tracker — MySQL Seed Data
-- Run AFTER database/schema.sql: mysql -u root -p ironlog_db < database/seed.sql
-- Demo login: demo@ironlog.local / password123

USE ironlog_db;

INSERT INTO users (id, name, email, password_hash, unit_pref, weekly_goal)
VALUES (1, 'Alex Rivera', 'demo@ironlog.local', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'kg', 4)
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- Seed workouts (relative to current date so charts always look fresh)
INSERT INTO workouts (id, user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes) VALUES
  (1, 1, 'push-hypertrophy', 'Push Day — Strength & Hypertrophy', DATE_SUB(CURDATE(), INTERVAL 35 DAY), 54, 4880, 12, 'Solid opening block. Focused on controlled bench tempo.'),
  (2, 1, 'pull-power', 'Pull Day — Back & Biceps', DATE_SUB(CURDATE(), INTERVAL 33 DAY), 52, 4210, 12, 'Felt strong on barbell rows, added straps on final set.'),
  (3, 1, 'leg-strength', 'Leg Day — Squat & Hinge', DATE_SUB(CURDATE(), INTERVAL 31 DAY), 62, 6540, 12, 'Deep squats felt crisp. Slight fatigue on split squats.'),
  (4, 1, 'push-hypertrophy', 'Push Day — Strength & Hypertrophy', DATE_SUB(CURDATE(), INTERVAL 26 DAY), 56, 5190, 12, 'Bumped bench working weight by 2.5 kg.'),
  (5, 1, 'pull-power', 'Pull Day — Back & Biceps', DATE_SUB(CURDATE(), INTERVAL 24 DAY), 51, 4490, 12, 'Strict pull-ups with 2s negative.'),
  (6, 1, 'leg-strength', 'Leg Day — Squat & Hinge', DATE_SUB(CURDATE(), INTERVAL 22 DAY), 64, 7020, 12, 'Squat PR approaching! Hamstrings lit up after RDLs.'),
  (7, 1, 'core-conditioning', 'Core & Metabolic Conditioning', DATE_SUB(CURDATE(), INTERVAL 19 DAY), 36, 1800, 9, 'Great conditioning finisher, kept heart rate high.'),
  (8, 1, 'push-hypertrophy', 'Push Day — Strength & Hypertrophy', DATE_SUB(CURDATE(), INTERVAL 15 DAY), 58, 5580, 12, 'Cleanest overhead press session yet.'),
  (9, 1, 'pull-power', 'Pull Day — Back & Biceps', DATE_SUB(CURDATE(), INTERVAL 13 DAY), 55, 4860, 12, 'Increased seated row weight and held peak contraction.'),
  (10, 1, 'leg-strength', 'Leg Day — Squat & Hinge', DATE_SUB(CURDATE(), INTERVAL 10 DAY), 61, 7480, 12, 'New squat top set: 105 kg x 5!'),
  (11, 1, 'upper-foundation', 'Upper Body Athletic', DATE_SUB(CURDATE(), INTERVAL 6 DAY), 48, 4340, 12, 'Quick, high-efficiency upper pump before weekend.'),
  (12, 1, 'push-hypertrophy', 'Push Day — Strength & Hypertrophy', DATE_SUB(CURDATE(), INTERVAL 3 DAY), 57, 5880, 12, 'Bench hit 87.5 kg x 6 cleanly. Triceps smoked.'),
  (13, 1, 'pull-power', 'Pull Day — Back & Biceps', DATE_SUB(CURDATE(), INTERVAL 1 DAY), 53, 5140, 12, 'Great lat activation and curl PR on final set.')
ON DUPLICATE KEY UPDATE title = VALUES(title);

-- Note: Exercises & templates are automatically imported from data/exercises.xml and
-- data/workout_templates.xml by api/init_db.php (and server.py) to avoid duplication.

INSERT INTO body_metrics (user_id, metric_date, body_weight, body_fat, chest_cm, waist_cm, arms_cm, thighs_cm, notes) VALUES
  (1, DATE_SUB(CURDATE(), INTERVAL 42 DAY), 78.6, 16.4, 99.0, 83.2, 35.1, 57.5, 'Baseline check-in'),
  (1, DATE_SUB(CURDATE(), INTERVAL 35 DAY), 78.3, 16.1, 99.2, 82.8, 35.2, 57.6, 'Morning weigh-in'),
  (1, DATE_SUB(CURDATE(), INTERVAL 28 DAY), 78.0, 15.8, 99.5, 82.3, 35.4, 57.8, 'Strength climbing steadily'),
  (1, DATE_SUB(CURDATE(), INTERVAL 21 DAY), 77.7, 15.5, 99.8, 81.9, 35.5, 58.0, 'Lean mass looks fuller'),
  (1, DATE_SUB(CURDATE(), INTERVAL 14 DAY), 77.4, 15.2, 100.0, 81.5, 35.7, 58.2, 'Consistent 4x/week split'),
  (1, DATE_SUB(CURDATE(), INTERVAL 7 DAY), 77.2, 14.9, 100.3, 81.1, 35.9, 58.4, 'Waist down over 2 cm'),
  (1, DATE_SUB(CURDATE(), INTERVAL 1 DAY), 76.9, 14.7, 100.6, 80.8, 36.1, 58.6, 'Best conditioning so far');
