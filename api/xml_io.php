<?php
/**
 * IronLog XML Import / Export Endpoint (PHP DOMDocument + SimpleXML + XSLT support)
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uid = current_user_id();

function build_workouts_xml(PDO $pdo, int $uid, ?int $singleId = null): string {
    $uStmt = $pdo->prepare("SELECT unit_pref FROM users WHERE id = ?");
    $uStmt->execute([$uid]);
    $unit = $uStmt->fetchColumn() ?: 'kg';

    $sql = "SELECT * FROM workouts WHERE user_id = ?";
    $params = [$uid];
    if ($singleId) {
        $sql .= " AND id = ?";
        $params[] = $singleId;
    }
    $sql .= " ORDER BY workout_date DESC, id DESC";
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $workouts = $stmt->fetchAll();

    $totalVol = 0.0;
    foreach ($workouts as $w) {
        $totalVol += (float)$w['total_volume'];
    }

    $dom = new DOMDocument('1.0', 'UTF-8');
    $dom->formatOutput = true;
    $dom->appendChild($dom->createProcessingInstruction('xml-stylesheet', 'type="text/xsl" href="../data/workout_report.xsl"'));

    $root = $dom->createElement('workoutLog');
    $root->setAttribute('version', '1.0');
    $root->setAttribute('exportedAt', date('c'));
    $dom->appendChild($root);

    $appendText = static function (DOMElement $parent, string $tag, string $value) use ($dom): void {
        $el = $dom->createElement($tag);
        $el->appendChild($dom->createTextNode($value));
        $parent->appendChild($el);
    };

    $meta = $dom->createElement('metadata');
    $appendText($meta, 'app', 'IronLog');
    $appendText($meta, 'unit', $unit);
    $appendText($meta, 'totalWorkouts', (string)count($workouts));
    $appendText($meta, 'totalVolume', (string)round($totalVol, 2));
    $root->appendChild($meta);

    $listNode = $dom->createElement('workouts');
    $root->appendChild($listNode);

    $setStmt = $pdo->prepare("
        SELECT ws.*, e.name AS exercise_name, e.category
        FROM workout_sets ws
        JOIN exercises e ON e.id = ws.exercise_id
        WHERE ws.workout_id = ?
        ORDER BY ws.id ASC
    ");

    foreach ($workouts as $w) {
        $wNode = $dom->createElement('workout');
        $wNode->setAttribute('id', (string)$w['id']);
        if (!empty($w['template_id'])) {
            $wNode->setAttribute('templateId', $w['template_id']);
        }
        $appendText($wNode, 'title', (string)$w['title']);
        $appendText($wNode, 'date', (string)$w['workout_date']);
        $appendText($wNode, 'durationMinutes', (string)$w['duration_minutes']);
        $appendText($wNode, 'totalVolume', (string)round((float)$w['total_volume'], 2));
        if (!empty($w['notes'])) {
            $appendText($wNode, 'notes', (string)$w['notes']);
        }

        $exListNode = $dom->createElement('exercises');
        $setStmt->execute([$w['id']]);
        $grouped = [];
        foreach ($setStmt->fetchAll() as $s) {
            $grouped[$s['exercise_id']]['meta'] = $s;
            $grouped[$s['exercise_id']]['sets'][] = $s;
        }
        foreach ($grouped as $exId => $data) {
            $exNode = $dom->createElement('exercise');
            $exNode->setAttribute('id', $exId);
            $exNode->setAttribute('name', $data['meta']['exercise_name']);
            $exNode->setAttribute('category', $data['meta']['category']);
            foreach ($data['sets'] as $s) {
                $setNode = $dom->createElement('set');
                $setNode->setAttribute('number', (string)$s['set_number']);
                $setNode->setAttribute('type', $s['set_type']);
                $setNode->setAttribute('weight', (string)$s['weight']);
                $setNode->setAttribute('reps', (string)$s['reps']);
                if ($s['rpe'] !== null) {
                    $setNode->setAttribute('rpe', (string)$s['rpe']);
                }
                $setNode->setAttribute('completed', $s['completed'] ? '1' : '0');
                $exNode->appendChild($setNode);
            }
            $exListNode->appendChild($exNode);
        }
        $wNode->appendChild($exListNode);
        $listNode->appendChild($wNode);
    }
    return $dom->saveXML();
}

if ($method === 'GET') {
    $singleId = isset($_GET['id']) ? (int)$_GET['id'] : null;
    $xml = build_workouts_xml($pdo, $uid, $singleId);
    $download = !empty($_GET['download']);
    $filename = $download ? ($singleId ? "ironlog-workout-{$singleId}.xml" : 'ironlog-workouts.xml') : null;
    xml_response($xml, 200, $filename);
}

if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    if (isset($_FILES['file']) && is_uploaded_file($_FILES['file']['tmp_name'])) {
        $raw = file_get_contents($_FILES['file']['tmp_name']);
    }
    if (!$raw) {
        json_response(['error' => 'No XML content received.'], 400);
    }

    libxml_use_internal_errors(true);
    $xml = simplexml_load_string($raw);
    if (!$xml) {
        $errs = array_map(fn($e) => trim($e->message), libxml_get_errors());
        libxml_clear_errors();
        json_response(['error' => 'Invalid XML document: ' . implode('; ', $errs)], 400);
    }

    $imported = 0;
    $pdo->beginTransaction();
    try {
        $insW = $pdo->prepare("INSERT INTO workouts (user_id, template_id, title, workout_date, duration_minutes, total_volume, total_sets, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        $insS = $pdo->prepare("INSERT INTO workout_sets (workout_id, exercise_id, set_number, set_type, weight, reps, rpe, completed, estimated_1rm) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
        $checkEx = $pdo->prepare("SELECT COUNT(*) FROM exercises WHERE id = ?");
        $insEx = $pdo->prepare("INSERT INTO exercises (id, name, category, equipment, difficulty, primary_muscles, is_custom, user_id) VALUES (?, ?, ?, 'Other', 'Intermediate', ?, 1, ?)");

        $nodes = $xml->getName() === 'workout' ? [$xml] : ($xml->workouts->workout ?? []);
        foreach ($nodes as $w) {
            $title = (string)($w->title ?: 'Imported Workout');
            $date = (string)($w->date ?: date('Y-m-d'));
            $dur = max(1, (int)($w->durationMinutes ?: 45));
            $notes = (string)($w->notes ?? '');
            $tplId = (string)($w['templateId'] ?? '') ?: null;

            $totalVol = 0.0;
            $totalSets = 0;
            foreach ($w->exercises->exercise as $ex) {
                foreach ($ex->set as $s) {
                    $type = (string)($s['type'] ?: 'normal');
                    $wt = (float)$s['weight'];
                    $rp = (int)$s['reps'];
                    $done = ((string)$s['completed'] !== '0' && (string)$s['completed'] !== 'false');
                    if ($done && $rp > 0) {
                        $totalSets++;
                        if ($type !== 'warmup') $totalVol += $wt * $rp;
                    }
                }
            }

            $insW->execute([$uid, $tplId, $title, $date, $dur, round($totalVol, 2), $totalSets, $notes]);
            $wId = (int)$pdo->lastInsertId();

            foreach ($w->exercises->exercise as $ex) {
                $exId = (string)$ex['id'];
                $exName = (string)($ex['name'] ?: $exId);
                $exCat = (string)($ex['category'] ?: 'Chest');
                $checkEx->execute([$exId]);
                if ((int)$checkEx->fetchColumn() === 0) {
                    $insEx->execute([$exId, $exName, $exCat, $exCat, $uid]);
                }
                $num = 1;
                foreach ($ex->set as $s) {
                    $wt = max(0.0, (float)$s['weight']);
                    $rp = max(0, (int)$s['reps']);
                    $rpe = isset($s['rpe']) && (string)$s['rpe'] !== '' ? (float)$s['rpe'] : null;
                    $type = (string)($s['type'] ?: 'normal');
                    $done = ((string)$s['completed'] !== '0' && (string)$s['completed'] !== 'false') ? 1 : 0;
                    $insS->execute([$wId, $exId, $num++, $type, $wt, $rp, $rpe, $done, estimate_1rm($wt, $rp)]);
                }
            }
            $imported++;
        }
        $pdo->commit();
        json_response(['ok' => true, 'imported' => $imported]);
    } catch (Throwable $e) {
        $pdo->rollBack();
        json_response(['error' => 'Import failed: ' . $e->getMessage()], 500);
    }
}

json_response(['error' => 'Method not allowed'], 405);
