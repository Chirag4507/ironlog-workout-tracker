<?php
/**
 * Shared API helper utilities for IronLog PHP backend.
 */

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

function send_cors_headers(): void {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

function json_response($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function xml_response(string $xml, int $status = 200, ?string $filename = null): void {
    http_response_code($status);
    header('Content-Type: application/xml; charset=utf-8');
    if ($filename) {
        header('Content-Disposition: attachment; filename="' . basename($filename) . '"');
    }
    echo $xml;
    exit;
}

function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function current_user_id(): int {
    return isset($_SESSION['user_id']) ? (int)$_SESSION['user_id'] : 1;
}

function estimate_1rm(float $weight, int $reps): float {
    if ($weight <= 0 || $reps <= 0) {
        return 0.0;
    }
    if ($reps === 1) {
        return round($weight, 2);
    }
    return round($weight * (1 + ($reps / 30.0)), 2); // Epley formula
}

function xml_escape(string $value): string {
    return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}
