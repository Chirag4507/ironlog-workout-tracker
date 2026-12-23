<?php
/**
 * IronLog Workout Templates / Routines API
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uid = current_user_id();

if ($method === 'GET') {
    $stmt = $pdo->prepare("SELECT * FROM workout_templates WHERE (is_custom = 0 OR user_id = ?) ORDER BY is_custom ASC, name ASC");
    $stmt->execute([$uid]);
    $templates = $stmt->fetchAll();

    $itemStmt = $pdo->prepare("
        SELECT te.exercise_id, te.target_sets, te.target_reps, te.rest_seconds, te.sort_order,
               e.name AS exercise_name, e.category, e.equipment
        FROM template_exercises te
        JOIN exercises e ON e.id = te.exercise_id
        WHERE te.template_id = ?
        ORDER BY te.sort_order ASC
    ");

    foreach ($templates as &$t) {
        $itemStmt->execute([$t['id']]);
        $t['exercises'] = $itemStmt->fetchAll();
    }

    json_response(['templates' => $templates, 'engine' => $conn['engine']]);
}

if ($method === 'POST') {
    $body = read_json_body();
    $name = trim($body['name'] ?? '');
    if (!$name) {
        json_response(['error' => 'Routine name is required.'], 400);
    }
    $id = preg_replace('/[^a-z0-9]+/', '-', strtolower($name));
    $id = trim($id, '-') . '-' . substr(uniqid(), -4);

    $pdo->beginTransaction();
    try {
        $stmt = $pdo->prepare("INSERT INTO workout_templates (id, user_id, name, focus, estimated_minutes, difficulty, description, is_custom) VALUES (?, ?, ?, ?, ?, ?, ?, 1)");
        $stmt->execute([
            $id,
            $uid,
            $name,
            trim($body['focus'] ?? 'Custom Split'),
            max(10, (int)($body['estimated_minutes'] ?? 45)),
            trim($body['difficulty'] ?? 'Intermediate'),
            trim($body['description'] ?? ''),
        ]);

        $insItem = $pdo->prepare("INSERT INTO template_exercises (template_id, exercise_id, sort_order, target_sets, target_reps, rest_seconds) VALUES (?, ?, ?, ?, ?, ?)");
        $order = 1;
        foreach (($body['exercises'] ?? []) as $item) {
            if (empty($item['exercise_id'])) continue;
            $insItem->execute([
                $id,
                trim($item['exercise_id']),
                $order++,
                max(1, (int)($item['target_sets'] ?? 3)),
                trim($item['target_reps'] ?? '8-12'),
                max(15, (int)($item['rest_seconds'] ?? 90)),
            ]);
        }
        $pdo->commit();
        json_response(['ok' => true, 'id' => $id], 201);
    } catch (Throwable $e) {
        $pdo->rollBack();
        json_response(['error' => 'Failed to create routine: ' . $e->getMessage()], 500);
    }
}

if ($method === 'DELETE') {
    $id = trim($_GET['id'] ?? '');
    $stmt = $pdo->prepare("DELETE FROM workout_templates WHERE id = ? AND is_custom = 1 AND user_id = ?");
    $stmt->execute([$id, $uid]);
    json_response(['ok' => true, 'deleted' => $stmt->rowCount()]);
}

json_response(['error' => 'Method not allowed'], 405);
