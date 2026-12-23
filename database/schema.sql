-- IronLog Gym Workout Tracker — MySQL 8 / MariaDB Database Schema
-- Import via phpMyAdmin or: mysql -u root -p < database/schema.sql

CREATE DATABASE IF NOT EXISTS ironlog_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE ironlog_db;

-- 1. Users table (supports PHP session auth with password_hash())
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  unit_pref ENUM('kg', 'lb') NOT NULL DEFAULT 'kg',
  weekly_goal TINYINT UNSIGNED NOT NULL DEFAULT 4,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Exercises catalog (seeded from data/exercises.xml)
CREATE TABLE IF NOT EXISTS exercises (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  category ENUM('Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio') NOT NULL,
  equipment VARCHAR(60) NOT NULL DEFAULT 'Barbell',
  difficulty ENUM('Beginner', 'Intermediate', 'Advanced') NOT NULL DEFAULT 'Intermediate',
  primary_muscles VARCHAR(160) NOT NULL,
  secondary_muscles VARCHAR(200) DEFAULT '',
  instructions TEXT,
  default_sets TINYINT UNSIGNED NOT NULL DEFAULT 3,
  default_reps VARCHAR(24) NOT NULL DEFAULT '8-12',
  is_custom TINYINT(1) NOT NULL DEFAULT 0,
  user_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_exercises_category (category),
  CONSTRAINT fk_exercises_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Workout Templates / Routines (seeded from data/workout_templates.xml)
CREATE TABLE IF NOT EXISTS workout_templates (
  id VARCHAR(64) PRIMARY KEY,
  user_id INT UNSIGNED NULL,
  name VARCHAR(120) NOT NULL,
  focus VARCHAR(120) NOT NULL DEFAULT 'General Strength',
  estimated_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 45,
  difficulty ENUM('Beginner', 'Intermediate', 'Advanced') NOT NULL DEFAULT 'Intermediate',
  description TEXT,
  is_custom TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_templates_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4. Template Exercise Junction Table
CREATE TABLE IF NOT EXISTS template_exercises (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  template_id VARCHAR(64) NOT NULL,
  exercise_id VARCHAR(64) NOT NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  target_sets TINYINT UNSIGNED NOT NULL DEFAULT 3,
  target_reps VARCHAR(24) NOT NULL DEFAULT '8-12',
  rest_seconds SMALLINT UNSIGNED NOT NULL DEFAULT 90,
  INDEX idx_te_template (template_id),
  CONSTRAINT fk_te_template FOREIGN KEY (template_id)
    REFERENCES workout_templates(id) ON DELETE CASCADE,
  CONSTRAINT fk_te_exercise FOREIGN KEY (exercise_id)
    REFERENCES exercises(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Workout Sessions
CREATE TABLE IF NOT EXISTS workouts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL DEFAULT 1,
  template_id VARCHAR(64) NULL,
  title VARCHAR(140) NOT NULL,
  workout_date DATE NOT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 45,
  total_volume DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  total_sets SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_workouts_user_date (user_id, workout_date),
  CONSTRAINT fk_workouts_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_workouts_template FOREIGN KEY (template_id)
    REFERENCES workout_templates(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- 6. Individual Logged Sets
CREATE TABLE IF NOT EXISTS workout_sets (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  workout_id INT UNSIGNED NOT NULL,
  exercise_id VARCHAR(64) NOT NULL,
  set_number SMALLINT UNSIGNED NOT NULL,
  set_type ENUM('normal', 'warmup', 'drop', 'failure') NOT NULL DEFAULT 'normal',
  weight DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
  reps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  rpe DECIMAL(3, 1) NULL,
  completed TINYINT(1) NOT NULL DEFAULT 1,
  estimated_1rm DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
  CHECK (weight >= 0),
  CHECK (reps >= 0),
  INDEX idx_sets_workout (workout_id),
  INDEX idx_sets_exercise (exercise_id),
  CONSTRAINT fk_sets_workout FOREIGN KEY (workout_id)
    REFERENCES workouts(id) ON DELETE CASCADE,
  CONSTRAINT fk_sets_exercise FOREIGN KEY (exercise_id)
    REFERENCES exercises(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 7. Body Metrics & Measurements Log
CREATE TABLE IF NOT EXISTS body_metrics (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL DEFAULT 1,
  metric_date DATE NOT NULL,
  body_weight DECIMAL(6, 2) NULL,
  body_fat DECIMAL(4, 1) NULL,
  chest_cm DECIMAL(5, 1) NULL,
  waist_cm DECIMAL(5, 1) NULL,
  arms_cm DECIMAL(5, 1) NULL,
  thighs_cm DECIMAL(5, 1) NULL,
  notes VARCHAR(255) DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_metrics_user_date (user_id, metric_date),
  CONSTRAINT fk_metrics_user FOREIGN KEY (user_id)
    REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 8. View: Personal Records per Exercise
CREATE OR REPLACE VIEW v_personal_records AS
SELECT
  w.user_id,
  e.id AS exercise_id,
  e.name AS exercise_name,
  e.category,
  MAX(ws.weight) AS max_weight,
  MAX(ws.estimated_1rm) AS best_1rm,
  MAX(ws.weight * ws.reps) AS best_set_volume,
  COUNT(ws.id) AS total_sets_logged,
  MAX(w.workout_date) AS last_performed
FROM workout_sets ws
INNER JOIN workouts w ON w.id = ws.workout_id
INNER JOIN exercises e ON e.id = ws.exercise_id
WHERE ws.completed = 1 AND ws.set_type != 'warmup'
GROUP BY w.user_id, e.id, e.name, e.category;
