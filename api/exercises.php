<?php
/**
 * IronLog Exercises API (JSON & XML)
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uid = current_user_id();

if ($method === 'GET') {
    $category = trim($_GET['category'] ?? '');
    $search = trim($_GET['q'] ?? '');
    $format = strtolower($_GET['format'] ?? 'json');

    $sql = "SELECT * FROM exercises WHERE (is_custom = 0 OR user_id = ?)";
    $params = [$uid];
    if ($category && $category !== 'All') {
        $sql .= " AND category = ?";
        $params[] = $category;
    }
    if ($search) {
        $sql .= " AND (LOWER(name) LIKE ? OR LOWER(primary_muscles) LIKE ? OR LOWER(equipment) LIKE ?)";
        $like = '%' . strtolower($search) . '%';
        $params[] = $like;
        $params[] = $like;
        $params[] = $like;
    }
    $sql .= " ORDER BY category ASC, name ASC";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    // If exercise history requested
    if (!empty($_GET['history_for'])) {
        $exId = trim($_GET['history_for']);
        $hStmt = $pdo->prepare("
            SELECT w.workout_date AS date, w.title,
                   MAX(ws.weight) AS max_weight,
                   MAX(ws.estimated_1rm) AS est_1rm,
                   SUM(ws.weight * ws.reps) AS volume,
                   COUNT(ws.id) AS sets
            FROM workout_sets ws
            JOIN workouts w ON w.id = ws.workout_id
            WHERE w.user_id = ? AND ws.exercise_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
            GROUP BY w.id, w.workout_date, w.title
            ORDER BY w.workout_date ASC
        ");
        $hStmt->execute([$uid, $exId]);
        json_response(['history' => $hStmt->fetchAll()]);
    }

    if ($format === 'xml') {
        $dom = new DOMDocument('1.0', 'UTF-8');
        $dom->formatOutput = true;
        $root = $dom->createElement('exerciseLibrary');
        $root->setAttribute('version', '1.0');
        $root->setAttribute('updated', date('Y-m-d'));
        $dom->appendChild($root);

        $appendText = static function (DOMElement $parent, string $tag, string $value) use ($dom): void {
            $child = $dom->createElement($tag);
            $child->appendChild($dom->createTextNode($value));
            $parent->appendChild($child);
        };

        foreach ($rows as $r) {
            $el = $dom->createElement('exercise');
            $el->setAttribute('id', $r['id']);
            $el->setAttribute('category', $r['category']);
            $appendText($el, 'name', (string)$r['name']);
            $appendText($el, 'equipment', (string)$r['equipment']);
            $appendText($el, 'difficulty', (string)$r['difficulty']);
            $appendText($el, 'primaryMuscles', (string)$r['primary_muscles']);
            $appendText($el, 'secondaryMuscles', (string)($r['secondary_muscles'] ?? ''));
            $appendText($el, 'defaultSets', (string)$r['default_sets']);
            $appendText($el, 'defaultReps', (string)$r['default_reps']);
            $appendText($el, 'instructions', (string)($r['instructions'] ?? ''));
            $root->appendChild($el);
        }
        xml_response($dom->saveXML());
    }

    json_response(['exercises' => $rows, 'engine' => $conn['engine']]);
}

if ($method === 'POST') {
    $body = read_json_body();
    $name = trim($body['name'] ?? '');
    $category = trim($body['category'] ?? 'Chest');
    if (!$name) {
        json_response(['error' => 'Exercise name is required.'], 400);
    }
    $id = preg_replace('/[^a-z0-9]+/', '-', strtolower($name));
    $id = trim($id, '-') . '-' . substr(uniqid(), -4);

    $stmt = $pdo->prepare("
        INSERT INTO exercises (id, name, category, equipment, difficulty, primary_muscles, secondary_muscles, instructions, default_sets, default_reps, is_custom, user_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ");
    $stmt->execute([
        $id,
        $name,
        $category,
        trim($body['equipment'] ?? 'Dumbbell'),
        trim($body['difficulty'] ?? 'Intermediate'),
        trim($body['primary_muscles'] ?? $category),
        trim($body['secondary_muscles'] ?? ''),
        trim($body['instructions'] ?? ''),
        max(1, (int)($body['default_sets'] ?? 3)),
        trim($body['default_reps'] ?? '8-12'),
        $uid,
    ]);
    json_response(['ok' => true, 'id' => $id], 201);
}

if ($method === 'DELETE') {
    $id = trim($_GET['id'] ?? '');
    if (!$id) {
        json_response(['error' => 'Exercise id required'], 400);
    }
    $stmt = $pdo->prepare("DELETE FROM exercises WHERE id = ? AND is_custom = 1 AND user_id = ?");
    $stmt->execute([$id, $uid]);
    json_response(['ok' => true, 'deleted' => $stmt->rowCount()]);
}

json_response(['error' => 'Method not allowed'], 405);
