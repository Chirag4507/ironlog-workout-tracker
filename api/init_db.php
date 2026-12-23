<?php
/**
 * IronLog Database Initializer & XML Seeder
 * Safe to run via browser (/api/init_db.php) or CLI (php api/init_db.php).
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();

$conn = get_db_connection();
$pdo = $conn['pdo'];
$driver = $conn['driver'];

function ensure_schema(PDO $pdo, string $driver): void {
    if ($driver === 'mysql') {
        $sql = file_get_contents(__DIR__ . '/../database/schema.sql');
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
            if ($stmt && stripos($stmt, 'CREATE DATABASE') === false && stripos($stmt, 'USE ') !== 0) {
                $pdo->exec($stmt);
            }
        }
        return;
    }

    // SQLite-compatible schema
    $pdo->exec("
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
    ");
}

function seed_from_xml(PDO $pdo, string $driver): array {
    $counts = ['exercises' => 0, 'templates' => 0, 'workouts' => 0, 'metrics' => 0];

    // Default user
    $userExists = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE id = 1")->fetchColumn();
    if ($userExists === 0) {
        $stmt = $pdo->prepare("INSERT INTO users (id, name, email, password_hash, unit_pref, weekly_goal) VALUES (1, ?, ?, ?, 'kg', 4)");
        $stmt->execute(['Alex Rivera', 'demo@ironlog.local', password_hash('password123', PASSWORD_DEFAULT)]);
    }

    // Seed exercises from data/exercises.xml using SimpleXML
    $exXml = simplexml_load_file(__DIR__ . '/../data/exercises.xml');
    if ($exXml) {
        $insertEx = $driver === 'mysql'
            ? $pdo->prepare("INSERT IGNORE INTO exercises (id, name, category, equipment, difficulty, primary_muscles, secondary_muscles, instructions, default_sets, default_reps, is_custom) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)")
            : $pdo->prepare("INSERT OR IGNORE INTO exercises (id, name, category, equipment, difficulty, primary_muscles, secondary_muscles, instructions, default_sets, default_reps, is_custom) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)");

        foreach ($exXml->exercise as $ex) {
            $insertEx->execute([
                (string)$ex['id'],
                (string)$ex->name,
                (string)$ex['category'],
                (string)$ex->equipment,
                (string)$ex->difficulty,
                (string)$ex->primaryMuscles,
                (string)$ex->secondaryMuscles,
                (string)$ex->instructions,
                (int)$ex->defaultSets,
                (string)$ex->defaultReps,
            ]);
            $counts['exercises']++;
        }
    }

    // Seed workout templates from data/workout_templates.xml
    $tplXml = simplexml_load_file(__DIR__ . '/../data/workout_templates.xml');
    if ($tplXml) {
        $checkTpl = $pdo->prepare("SELECT COUNT(*) FROM workout_templates WHERE id = ?");
        $insertTpl = $pdo->prepare("INSERT INTO workout_templates (id, user_id, name, focus, estimated_minutes, difficulty, description, is_custom) VALUES (?, NULL, ?, ?, ?, ?, ?, 0)");
        $insertItem = $pdo->prepare("INSERT INTO template_exercises (template_id, exercise_id, sort_order, target_sets, target_reps, rest_seconds) VALUES (?, ?, ?, ?, ?, ?)");

        foreach ($tplXml->template as $tpl) {
            $tplId = (string)$tpl['id'];
            $checkTpl->execute([$tplId]);
            if ((int)$checkTpl->fetchColumn() === 0) {
                $insertTpl->execute([
                    $tplId,
                    (string)$tpl->name,
                    (string)$tpl->focus,
                    (int)$tpl->estimatedMinutes,
                    (string)$tpl->difficulty,
                    (string)$tpl->description,
                ]);
                $order = 1;
                foreach ($tpl->exercises->item as $item) {
                    $insertItem->execute([
                        $tplId,
                        (string)$item['exerciseId'],
                        $order++,
                        (int)$item['sets'],
                        (string)$item['reps'],
                        (int)$item['restSeconds'],
                    ]);
                }
            }
            $counts['templates']++;
        }
    }

    // Seed sample workouts if table empty
    $workoutCount = (int)$pdo->query("SELECT COUNT(*) FROM workouts")->fetchColumn();
    if ($workoutCount === 0) {
        $samples = [
            ['push-hypertrophy', 'Push Day — Strength & Hypertrophy', 35, 54, 'Solid opening block. Controlled bench tempo.', [
                ['bench-press', [[75, 8, 7.5], [80, 6, 8], [80, 6, 8.5]]],
                ['incline-db-press', [[26, 10, 7.5], [26, 10, 8], [26, 9, 8.5]]],
                ['overhead-press', [[45, 8, 7.5], [47.5, 6, 8.5], [47.5, 6, 9]]],
                ['lateral-raise', [[10, 14, 8], [10, 14, 8.5], [10, 12, 9]]],
            ]],
            ['pull-power', 'Pull Day — Back & Biceps', 33, 52, 'Felt strong on barbell rows.', [
                ['barbell-row', [[65, 10, 7.5], [70, 8, 8], [70, 8, 8.5]]],
                ['pull-ups', [[0, 8, 8], [0, 8, 8.5], [0, 7, 9]]],
                ['seated-cable-row', [[55, 12, 8], [55, 11, 8.5], [55, 10, 9]]],
                ['barbell-curl', [[30, 12, 8], [32.5, 10, 8.5], [32.5, 10, 9]]],
            ]],
            ['leg-strength', 'Leg Day — Squat & Hinge', 31, 62, 'Deep squats felt crisp.', [
                ['back-squat', [[90, 6, 7.5], [95, 6, 8], [95, 5, 8.5]]],
                ['rdl', [[80, 10, 7.5], [85, 8, 8], [85, 8, 8.5]]],
                ['leg-press', [[140, 12, 8], [150, 12, 8.5], [150, 10, 9]]],
                ['standing-calf-raise', [[60, 15, 8], [65, 14, 8.5], [65, 14, 9]]],
            ]],
            ['push-hypertrophy', 'Push Day — Strength & Hypertrophy', 15, 58, 'Cleanest overhead press session yet.', [
                ['bench-press', [[80, 8, 8], [85, 6, 8.5], [85, 6, 9]]],
                ['incline-db-press', [[28, 10, 8], [28, 10, 8.5], [28, 9, 9]]],
                ['overhead-press', [[47.5, 8, 8], [50, 6, 8.5], [50, 6, 9]]],
                ['tricep-pushdown', [[25, 14, 8], [27.5, 12, 8.5], [27.5, 12, 9]]],
            ]],
            ['leg-strength', 'Leg Day — Squat & Hinge', 10, 61, 'New squat top set: 105 kg x 5!', [
                ['back-squat', [[95, 6, 8], [100, 5, 8.5], [105, 5, 9]]],
                ['rdl', [[85, 10, 8], [90, 8, 8.5], [90, 8, 9]]],
                ['leg-press', [[155, 12, 8], [160, 12, 8.5], [160, 10, 9]]],
                ['leg-curl', [[42.5, 14, 8], [45, 12, 8.5], [45, 12, 9]]],
            ]],
            ['push-hypertrophy', 'Push Day — Strength & Hypertrophy', 3, 57, 'Bench hit 87.5 kg x 6 cleanly.', [
                ['bench-press', [[82.5, 7, 8], [87.5, 6, 8.5], [87.5, 6, 9]]],
                ['incline-db-press', [[30, 10, 8], [30, 9, 8.5], [30, 9, 9]]],
                ['overhead-press', [[50, 8, 8], [52.5, 6, 8.5], [52.5, 6, 9]]],
                ['lateral-raise', [[12, 14, 8], [12, 13, 8.5], [12, 12, 9]]],
            ]],
            ['pull-power', 'Pull Day — Back & Biceps', 1, 53, 'Curl PR on final set!', [
                ['barbell-row', [[72.5, 10, 8], [77.5, 8, 8.5], [77.5, 8, 9]]],
                ['pull-ups', [[5, 8, 8], [5, 8, 8.5], [5, 7, 9]]],
                ['seated-cable-row', [[62.5, 12, 8], [65, 10, 8.5], [65, 10, 9]]],
                ['barbell-curl', [[32.5, 12, 8], [35, 10, 8.5], [35, 10, 9]]],
            ]],
        ];

        $insertW = $pdo->prepare("INSERT INTO workouts (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes) VALUES (1, ?, ?, ?, ?, ?, ?, ?)");
        $insertS = $pdo->prepare("INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm) VALUES (?, ?, ?, 'normal', ?, ?, ?, 1, ?)");

        foreach ($samples as $s) {
            [$tplId, $title, $daysAgo, $dur, $notes, $exList] = $s;
            $date = date('Y-m-d', strtotime("-{$daysAgo} days"));
            $totalVol = 0;
            $totalSets = 0;
            foreach ($exList as $item) {
                foreach ($item[1] as $set) {
                    $totalVol += $set[0] * $set[1];
                    $totalSets++;
                }
            }
            $insertW->execute([$tplId, $title, $date, $dur, $totalVol, $totalSets, $notes]);
            $wId = (int)$pdo->lastInsertId();
            foreach ($exList as $item) {
                $exId = $item[0];
                $num = 1;
                foreach ($item[1] as $set) {
                    $insertS->execute([$wId, $exId, $num++, $set[0], $set[1], $set[2], estimate_1rm($set[0], $set[1])]);
                }
            }
            $counts['workouts']++;
        }
    }

    // Seed body metrics if table empty
    $metricCount = (int)$pdo->query("SELECT COUNT(*) FROM body_metrics")->fetchColumn();
    if ($metricCount === 0) {
        $metrics = [
            [42, 78.6, 16.4, 99.0, 83.2, 35.1, 57.5, 'Baseline check-in'],
            [28, 78.0, 15.8, 99.5, 82.3, 35.4, 57.8, 'Strength climbing steadily'],
            [14, 77.4, 15.2, 100.0, 81.5, 35.7, 58.2, 'Consistent 4x/week split'],
            [1, 76.9, 14.7, 100.6, 80.8, 36.1, 58.6, 'Best conditioning so far'],
        ];
        $insM = $pdo->prepare("INSERT INTO body_metrics (user_id, metric_date, body_weight, body_fat, chest_cm, waist_cm, arms_cm, thighs_cm, notes) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($metrics as $m) {
            $insM->execute([date('Y-m-d', strtotime("-{$m[0]} days")), $m[1], $m[2], $m[3], $m[4], $m[5], $m[6], $m[7]]);
            $counts['metrics']++;
        }
    }

    return $counts;
}

ensure_schema($pdo, $driver);
$counts = seed_from_xml($pdo, $driver);

json_response([
    'ok' => true,
    'engine' => $conn['engine'],
    'driver' => $driver,
    'seeded' => $counts,
]);
