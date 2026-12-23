<?php
/**
 * IronLog Body Metrics API
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uid = current_user_id();

if ($method === 'GET') {
    $stmt = $pdo->prepare("SELECT * FROM body_metrics WHERE user_id = ? ORDER BY metric_date ASC, id ASC");
    $stmt->execute([$uid]);
    json_response(['metrics' => $stmt->fetchAll(), 'engine' => $conn['engine']]);
}

if ($method === 'POST') {
    $body = read_json_body();
    $date = trim($body['metric_date'] ?? date('Y-m-d'));
    $stmt = $pdo->prepare("INSERT INTO body_metrics (user_id, metric_date, body_weight, body_fat, chest_cm, waist_cm, arms_cm, thighs_cm, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    $num = function($k) use ($body) {
        return (isset($body[$k]) && $body[$k] !== '' && $body[$k] !== null) ? (float)$body[$k] : null;
    };
    $stmt->execute([
        $uid,
        $date,
        $num('body_weight'),
        $num('body_fat'),
        $num('chest_cm'),
        $num('waist_cm'),
        $num('arms_cm'),
        $num('thighs_cm'),
        trim($body['notes'] ?? ''),
    ]);
    json_response(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
}

if ($method === 'DELETE') {
    $id = (int)($_GET['id'] ?? 0);
    $stmt = $pdo->prepare("DELETE FROM body_metrics WHERE id = ? AND user_id = ?");
    $stmt->execute([$id, $uid]);
    json_response(['ok' => true, 'deleted' => $stmt->rowCount()]);
}

json_response(['error' => 'Method not allowed'], 405);
