<?php
/**
 * IronLog Database Configuration (PHP PDO)
 * Supports MySQL 8 / MariaDB (primary for XAMPP/MAMP/LAMP) with automatic SQLite fallback.
 */

define('IRONLOG_APP_NAME', 'IronLog');
define('IRONLOG_DB_DRIVER', getenv('IRONLOG_DB_DRIVER') ?: 'auto'); // 'mysql', 'sqlite', or 'auto'
define('IRONLOG_MYSQL_HOST', getenv('DB_HOST') ?: '127.0.0.1');
define('IRONLOG_MYSQL_PORT', getenv('DB_PORT') ?: '3306');
define('IRONLOG_MYSQL_DB', getenv('DB_NAME') ?: 'ironlog_db');
define('IRONLOG_MYSQL_USER', getenv('DB_USER') ?: 'root');
define('IRONLOG_MYSQL_PASS', getenv('DB_PASS') ?: '');
define('IRONLOG_SQLITE_PATH', __DIR__ . '/../database/gym_tracker.db');

function get_db_connection(): array {
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }

    $driverPref = strtolower(IRONLOG_DB_DRIVER);

    if ($driverPref === 'mysql' || $driverPref === 'auto') {
        try {
            $dsn = sprintf(
                'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
                IRONLOG_MYSQL_HOST,
                IRONLOG_MYSQL_PORT,
                IRONLOG_MYSQL_DB
            );
            $pdo = new PDO($dsn, IRONLOG_MYSQL_USER, IRONLOG_MYSQL_PASS, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES => false,
            ]);
            $cached = ['pdo' => $pdo, 'driver' => 'mysql', 'engine' => 'MySQL + PHP (PDO)'];
            return $cached;
        } catch (PDOException $e) {
            if ($driverPref === 'mysql') {
                http_response_code(500);
                header('Content-Type: application/json');
                echo json_encode(['error' => 'MySQL connection failed: ' . $e->getMessage()]);
                exit;
            }
        }
    }

    // Automatic SQLite fallback when MySQL is unavailable
    $dir = dirname(IRONLOG_SQLITE_PATH);
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    $pdo = new PDO('sqlite:' . IRONLOG_SQLITE_PATH, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON;');
    $cached = ['pdo' => $pdo, 'driver' => 'sqlite', 'engine' => 'SQLite + PHP (PDO)'];
    return $cached;
}
