<?php
/**
 * IronLog Dashboard Statistics & Aggregations API
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

send_cors_headers();
$conn = get_db_connection();
$pdo = $conn['pdo'];
$uid = current_user_id();

// All workouts for stats computation
$wStmt = $pdo->prepare("SELECT id, title, workout_date, duration_minutes, total_volume, total_sets FROM workouts WHERE user_id = ? ORDER BY workout_date ASC");
$wStmt->execute([$uid]);
$workouts = $wStmt->fetchAll();

$today = new DateTimeImmutable('today');
$thirtyAgo = $today->modify('-30 days')->format('Y-m-d');
$weekStart = $today->modify('monday this week')->format('Y-m-d');

$totalWorkouts = count($workouts);
$workouts30d = 0;
$workoutsThisWeek = 0;
$totalVolume = 0.0;
$volume30d = 0.0;
$dates = [];
$heatmap = [];

foreach ($workouts as $w) {
    $d = $w['workout_date'];
    $vol = (float)$w['total_volume'];
    $totalVolume += $vol;
    $dates[$d] = true;
    $heatmap[$d] = ($heatmap[$d] ?? 0) + $vol;
    if ($d >= $thirtyAgo) {
        $workouts30d++;
        $volume30d += $vol;
    }
    if ($d >= $weekStart) {
        $workoutsThisWeek++;
    }
}

// Compute active weekly streak (consecutive weeks with >= 1 workout)
$streakDays = 0;
$cursor = $today;
if (!isset($dates[$cursor->format('Y-m-d')])) {
    $cursor = $cursor->modify('-1 day');
}
while (isset($dates[$cursor->format('Y-m-d')])) {
    $streakDays++;
    $cursor = $cursor->modify('-1 day');
}

$activeWeeks = [];
foreach (array_keys($dates) as $d) {
    $dt = new DateTimeImmutable($d);
    $activeWeeks[$dt->format('o-W')] = true;
}
$streakWeeks = 0;
$wkCursor = $today;
if (!isset($activeWeeks[$wkCursor->format('o-W')])) {
    $wkCursor = $wkCursor->modify('-1 week');
}
while (isset($activeWeeks[$wkCursor->format('o-W')])) {
    $streakWeeks++;
    $wkCursor = $wkCursor->modify('-1 week');
}

// Muscle group breakdown
$mStmt = $pdo->prepare("
    SELECT e.category, COUNT(ws.id) AS sets, ROUND(SUM(ws.weight * ws.reps), 2) AS volume
    FROM workout_sets ws
    JOIN workouts w ON w.id = ws.workout_id
    JOIN exercises e ON e.id = ws.exercise_id
    WHERE w.user_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
    GROUP BY e.category
    ORDER BY volume DESC
");
$mStmt->execute([$uid]);
$muscleSplit = $mStmt->fetchAll();

// Personal records
$prStmt = $pdo->prepare("
    SELECT e.id AS exercise_id, e.name AS exercise_name, e.category,
           MAX(ws.weight) AS max_weight,
           ROUND(MAX(ws.estimated_1rm), 2) AS best_1rm,
           ROUND(MAX(ws.weight * ws.reps), 2) AS best_set_volume,
           COUNT(ws.id) AS total_sets_logged,
           MAX(w.workout_date) AS last_performed
    FROM workout_sets ws
    JOIN workouts w ON w.id = ws.workout_id
    JOIN exercises e ON e.id = ws.exercise_id
    WHERE w.user_id = ? AND ws.completed = 1 AND ws.set_type != 'warmup'
    GROUP BY e.id, e.name, e.category
    ORDER BY best_1rm DESC
");
$prStmt->execute([$uid]);
$prs = $prStmt->fetchAll();

// Weekly volume trend (last 8 weeks)
$weeklyTrend = [];
for ($i = 7; $i >= 0; $i--) {
    $start = $today->modify("monday this week")->modify("-{$i} weeks");
    $end = $start->modify('+6 days');
    $sStr = $start->format('Y-m-d');
    $eStr = $end->format('Y-m-d');
    $vol = 0.0;
    $cnt = 0;
    foreach ($workouts as $w) {
        if ($w['workout_date'] >= $sStr && $w['workout_date'] <= $eStr) {
            $vol += (float)$w['total_volume'];
            $cnt++;
        }
    }
    $weeklyTrend[] = [
        'label' => $start->format('M j'),
        'volume' => round($vol, 2),
        'sessions' => $cnt,
    ];
}

// Table counts for DB inspector
$tableCounts = [];
foreach (['users', 'exercises', 'workout_templates', 'template_exercises', 'workouts', 'workout_sets', 'body_metrics'] as $tbl) {
    $tableCounts[$tbl] = (int)$pdo->query("SELECT COUNT(*) FROM {$tbl}")->fetchColumn();
}

json_response([
    'engine' => $conn['engine'],
    'driver' => $conn['driver'],
    'summary' => [
        'total_workouts' => $totalWorkouts,
        'workouts_30d' => $workouts30d,
        'workouts_this_week' => $workoutsThisWeek,
        'total_volume' => round($totalVolume, 2),
        'volume_30d' => round($volume30d, 2),
        'streak_days' => $streakDays,
        'streak_weeks' => $streakWeeks,
        'pr_count' => count($prs),
    ],
    'weekly_trend' => $weeklyTrend,
    'muscle_split' => $muscleSplit,
    'personal_records' => $prs,
    'heatmap' => $heatmap,
    'table_counts' => $tableCounts,
]);
