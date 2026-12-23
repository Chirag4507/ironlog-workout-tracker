<?php
/**
 * IronLog Workouts & Sets CRUD API (JSON & XML)
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uid = current_user_id();

function fetch_workout_with_sets(PDO $pdo, int $uid, ?int $singleId = null): array {
    $sql = "SELECT * FROM workouts WHERE user_id = ?";
    $params = [$uid];
    if ($singleId !== null) {
        $sql .= " AND id = ?";
        $params[] = $singleId;
    }
    $sql .= " ORDER BY workout_date DESC, id DESC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $workouts = $stmt->fetchAll();

    $setStmt = $pdo->prepare("
        SELECT ws.*, e.name AS exercise_name, e.category
        FROM workout_sets ws
        JOIN exercises e ON e.id = ws.exercise_id
        WHERE ws.workout_id = ?
        ORDER BY ws.id ASC
    ");

    foreach ($workouts as &$w) {
        $setStmt->execute([$w['id']]);
        $sets = $setStmt->fetchAll();
        $grouped = [];
        foreach ($sets as $s) {
            $eid = $s['exercise_id'];
            if (!isset($grouped[$eid])) {
                $grouped[$eid] = [
                    'exercise_id' => $eid,
                    'exercise_name' => $s['exercise_name'],
                    'category' => $s['category'],
                    'sets' => [],
                ];
            }
            $grouped[$eid]['sets'][] = [
                'id' => (int)$s['id'],
                'set_number' => (int)$s['set_number'],
                'set_type' => $s['set_type'],
                'weight' => (float)$s['weight'],
                'reps' => (int)$s['reps'],
                'rpe' => $s['rpe'] !== null ? (float)$s['rpe'] : null,
                'completed' => (bool)$s['completed'],
                'estimated_1rm' => (float)$s['estimated_1rm'],
            ];
        }
        $w['id'] = (int)$w['id'];
        $w['duration_minutes'] = (int)$w['duration_minutes'];
        $w['total_volume'] = (float)$w['total_volume'];
        $w['total_sets'] = (int)$w['total_sets'];
        $w['exercises'] = array_values($grouped);
    }
    return $workouts;
}

if ($method === 'GET') {
    $singleId = isset($_GET['id']) ? (int)$_GET['id'] : null;
    $workouts = fetch_workout_with_sets($pdo, $uid, $singleId);
    if ($singleId !== null) {
        if (!$workouts) {
            json_response(['error' => 'Workout not found'], 404);
        }
        json_response(['workout' => $workouts[0]]);
    }
    json_response(['workouts' => $workouts, 'engine' => $conn['engine']]);
}

if ($method === 'POST' || $method === 'PUT') {
    $body = read_json_body();
    $title = trim($body['title'] ?? 'Workout Session');
    $date = trim($body['workout_date'] ?? date('Y-m-d'));
    $duration = max(1, (int)($body['duration_minutes'] ?? 45));
    $notes = trim($body['notes'] ?? '');
    $templateId = !empty($body['template_id']) ? trim($body['template_id']) : null;
    $exercises = $body['exercises'] ?? [];

    $totalVolume = 0.0;
    $totalSets = 0;
    foreach ($exercises as $ex) {
        foreach (($ex['sets'] ?? []) as $s) {
            $completed = !isset($s['completed']) || (bool)$s['completed'];
            $type = $s['set_type'] ?? 'normal';
            $w = max(0.0, (float)($s['weight'] ?? 0));
            $r = max(0, (int)($s['reps'] ?? 0));
            if ($completed && $r > 0) {
                $totalSets++;
                if ($type !== 'warmup') {
                    $totalVolume += ($w * $r);
                }
            }
        }
    }

    $pdo->beginTransaction();
    try {
        if ($method === 'PUT' && !empty($body['id'])) {
            $wId = (int)$body['id'];
            $upd = $pdo->prepare("UPDATE workouts SET template_id = ?, title = ?, workout_date = ?, duration_minutes = ?, total_volume = ?, total_sets = ?, notes = ? WHERE id = ? AND user_id = ?");
            $upd->execute([$templateId, $title, $date, $duration, round($totalVolume, 2), $totalSets, $notes, $wId, $uid]);
            $pdo->prepare("DELETE FROM workout_sets WHERE workout_id = ?")->execute([$wId]);
        } else {
            $ins = $pdo->prepare("INSERT INTO workouts (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
            $ins->execute([$uid, $templateId, $title, $date, $duration, round($totalVolume, 2), $totalSets, $notes]);
            $wId = (int)$pdo->lastInsertId();
        }

        $insSet = $pdo->prepare("INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($exercises as $ex) {
            $exId = trim($ex['exercise_id'] ?? '');
            if (!$exId) continue;
            $num = 1;
            foreach (($ex['sets'] ?? []) as $s) {
                $w = max(0.0, (float)($s['weight'] ?? 0));
                $r = max(0, (int)($s['reps'] ?? 0));
                $rpe = isset($s['rpe']) && $s['rpe'] !== '' && $s['rpe'] !== null ? (float)$s['rpe'] : null;
                $type = in_array($s['set_type'] ?? 'normal', ['normal', 'warmup', 'drop', 'failure'], true) ? $s['set_type'] : 'normal';
                $completed = (!isset($s['completed']) || (bool)$s['completed']) ? 1 : 0;
                $insSet->execute([$wId, $exId, $num++, $type, $w, $r, $rpe, $completed, estimate_1rm($w, $r)]);
            }
        }
        $pdo->commit();
        $saved = fetch_workout_with_sets($pdo, $uid, $wId);
        json_response(['ok' => true, 'workout' => $saved[0] ?? null], $method === 'POST' ? 201 : 200);
    } catch (Throwable $e) {
        $pdo->rollBack();
        json_response(['error' => 'Failed to save workout: ' . $e->getMessage()], 500);
    }
}

if ($method === 'DELETE') {
    $id = (int)($_GET['id'] ?? 0);
    if ($id <= 0) {
        json_response(['error' => 'Workout id required'], 400);
    }
    $stmt = $pdo->prepare("DELETE FROM workouts WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $uid]);
    json_response(['ok' => true, 'deleted' => $stmt->rowCount()]);
}

json_response(['error' => 'Method not allowed'], 405);
