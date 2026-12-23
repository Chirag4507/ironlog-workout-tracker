<?php
/**
 * IronLog Auth & Profile Endpoint (PHP Sessions + password_hash)
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';

if ($method === 'GET') {
    $uid = current_user_id();
    $stmt = $pdo->prepare("SELECT id, name, email, unit_pref, weekly_goal, created_at FROM users WHERE id = ?");
    $stmt->execute([$uid]);
    $user = $stmt->fetch();
    json_response([
        'authenticated' => isset($_SESSION['user_id']),
        'engine' => $conn['engine'],
        'driver' => $conn['driver'],
        'user' => $user ?: ['id' => 1, 'name' => 'Alex Rivera', 'email' => 'demo@ironlog.local', 'unit_pref' => 'kg', 'weekly_goal' => 4],
    ]);
}

$body = read_json_body();

if ($method === 'POST' && $action === 'register') {
    $name = trim($body['name'] ?? '');
    $email = strtolower(trim($body['email'] ?? ''));
    $pass = (string)($body['password'] ?? '');
    if (!$name || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($pass) < 6) {
        json_response(['error' => 'Valid name, email, and 6+ character password are required.'], 400);
    }
    try {
        $stmt = $pdo->prepare("INSERT INTO users (name, email, password_hash, unit_pref, weekly_goal) VALUES (?, ?, ?, 'kg', 4)");
        $stmt->execute([$name, $email, password_hash($pass, PASSWORD_DEFAULT)]);
        $uid = (int)$pdo->lastInsertId();
        $_SESSION['user_id'] = $uid;
        json_response(['ok' => true, 'user' => ['id' => $uid, 'name' => $name, 'email' => $email, 'unit_pref' => 'kg', 'weekly_goal' => 4]], 201);
    } catch (PDOException $e) {
        json_response(['error' => 'An account with this email already exists.'], 409);
    }
}

if ($method === 'POST' && $action === 'login') {
    $email = strtolower(trim($body['email'] ?? ''));
    $pass = (string)($body['password'] ?? '');
    $stmt = $pdo->prepare("SELECT id, name, email, password_hash, unit_pref, weekly_goal FROM users WHERE email = ?");
    $stmt->execute([$email]);
    $user = $stmt->fetch();
    if (!$user || !password_verify($pass, $user['password_hash'])) {
        json_response(['error' => 'Invalid email or password.'], 401);
    }
    $_SESSION['user_id'] = (int)$user['id'];
    unset($user['password_hash']);
    json_response(['ok' => true, 'user' => $user]);
}

if ($method === 'POST' && $action === 'logout') {
    unset($_SESSION['user_id']);
    json_response(['ok' => true]);
}

if ($method === 'PUT' || ($method === 'POST' && $action === 'preferences')) {
    $uid = current_user_id();
    $unit = ($body['unit_pref'] ?? 'kg') === 'lb' ? 'lb' : 'kg';
    $goal = max(1, min(14, (int)($body['weekly_goal'] ?? 4)));
    $name = trim($body['name'] ?? '');
    if ($name) {
        $stmt = $pdo->prepare("UPDATE users SET name = ?, unit_pref = ?, weekly_goal = ? WHERE id = ?");
        $stmt->execute([$name, $unit, $goal, $uid]);
    } else {
        $stmt = $pdo->prepare("UPDATE users SET unit_pref = ?, weekly_goal = ? WHERE id = ?");
        $stmt->execute([$unit, $goal, $uid]);
    }
    json_response(['ok' => true, 'unit_pref' => $unit, 'weekly_goal' => $goal]);
}

json_response(['error' => 'Unsupported auth request'], 400);
