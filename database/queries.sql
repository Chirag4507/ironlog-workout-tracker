-- IronLog Gym Workout Tracker — Sample Queries Reference
-- Demonstrates SQL JOINs, Aggregations, CTEs, Views, and Window Functions

-- 1. Personal Records across all exercises (uses view)
SELECT exercise_name, category, max_weight, best_1rm, best_set_volume, last_performed
FROM v_personal_records
WHERE user_id = 1
ORDER BY best_1rm DESC;

-- 2. Weekly total volume trend (last 8 weeks)
SELECT
  YEARWEEK(workout_date, 1) AS iso_week,
  MIN(workout_date) AS week_start,
  COUNT(*) AS sessions,
  SUM(total_sets) AS sets_completed,
  ROUND(SUM(total_volume), 2) AS weekly_volume
FROM workouts
WHERE user_id = 1
  AND workout_date >= DATE_SUB(CURDATE(), INTERVAL 56 DAY)
GROUP BY YEARWEEK(workout_date, 1)
ORDER BY iso_week ASC;

-- 3. Muscle group volume distribution
SELECT
  e.category AS muscle_group,
  COUNT(ws.id) AS working_sets,
  ROUND(SUM(ws.weight * ws.reps), 2) AS volume_lifted
FROM workout_sets ws
JOIN workouts w ON w.id = ws.workout_id
JOIN exercises e ON e.id = ws.exercise_id
WHERE w.user_id = 1 AND ws.completed = 1 AND ws.set_type != 'warmup'
GROUP BY e.category
ORDER BY volume_lifted DESC;

-- 4. Progressive overload progression for Barbell Bench Press
SELECT
  w.workout_date,
  MAX(ws.weight) AS top_weight,
  ROUND(MAX(ws.estimated_1rm), 1) AS est_1rm,
  ROUND(SUM(ws.weight * ws.reps), 1) AS session_volume
FROM workout_sets ws
JOIN workouts w ON w.id = ws.workout_id
WHERE w.user_id = 1
  AND ws.exercise_id = 'bench-press'
  AND ws.completed = 1
  AND ws.set_type != 'warmup'
GROUP BY w.id, w.workout_date
ORDER BY w.workout_date ASC;

-- 5. Rank workouts by volume using a Window Function (MySQL 8+)
SELECT
  title,
  workout_date,
  duration_minutes,
  total_volume,
  RANK() OVER (ORDER BY total_volume DESC) AS volume_rank
FROM workouts
WHERE user_id = 1
ORDER BY volume_rank
LIMIT 10;

-- 6. Latest body weight and change from first entry using CTE
WITH ordered_metrics AS (
  SELECT
    metric_date,
    body_weight,
    FIRST_VALUE(body_weight) OVER (ORDER BY metric_date ASC) AS start_weight,
    LAST_VALUE(body_weight) OVER (
      ORDER BY metric_date ASC
      ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
    ) AS latest_weight
  FROM body_metrics
  WHERE user_id = 1 AND body_weight IS NOT NULL
)
SELECT DISTINCT
  start_weight,
  latest_weight,
  ROUND(latest_weight - start_weight, 2) AS weight_delta
FROM ordered_metrics;
