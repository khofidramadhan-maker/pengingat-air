<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Jakarta');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

final class ApiException extends RuntimeException
{
    public function __construct(string $message, public readonly int $status = 400)
    {
        parent::__construct($message);
    }
}

function respond(array $data, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function connectDatabase(): PDO
{
    $host = getenv('HYDROCARE_DB_HOST') ?: '127.0.0.1';
    $port = getenv('HYDROCARE_DB_PORT') ?: '3306';
    $database = getenv('HYDROCARE_DB_NAME') ?: 'pengingat';
    $username = getenv('HYDROCARE_DB_USER') ?: 'root';
    $password = getenv('HYDROCARE_DB_PASSWORD') ?: '';
    $dsn = "mysql:host={$host};port={$port};dbname={$database};charset=utf8mb4";

    return new PDO($dsn, $username, $password, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function requestData(): array
{
    $raw = file_get_contents('php://input');
    $data = json_decode($raw === false ? '' : $raw, true);
    if (!is_array($data)) {
        throw new ApiException('Data permintaan tidak valid.');
    }
    return $data;
}

function currentUserId(): int
{
    if (!isset($_SESSION['user_id']) || !is_int($_SESSION['user_id'])) {
        throw new ApiException('Silakan masuk terlebih dahulu.', 401);
    }
    return $_SESSION['user_id'];
}

function validTime(mixed $value): bool
{
    return is_string($value) && preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $value) === 1;
}

function dailyTarget(int $age, float $weight, string $activity): int
{
    $bonus = ['Rendah' => 0, 'Sedang' => 1, 'Tinggi' => 2][$activity];
    $rate = max(30, min(35, 32 + $bonus + ($age >= 60 ? -1 : 0)));
    return (int) (round($weight * $rate / 50) * 50);
}

function accountResponse(PDO $pdo, int $userId): ?array
{
    $statement = $pdo->prepare(
        'SELECT u.id, u.name, u.email, u.gender, u.age, u.weight, u.activity,
                u.wake_time, u.sleep_time, r.is_enabled, r.start_time,
                r.end_time, r.interval_hours
         FROM users u
         LEFT JOIN reminder_settings r ON r.user_id = u.id
         WHERE u.id = ?'
    );
    $statement->execute([$userId]);
    $user = $statement->fetch();
    if (!$user) {
        return null;
    }

    $today = (new DateTimeImmutable('now', new DateTimeZone('Asia/Jakarta')))->format('Y-m-d');
    $logsQuery = $pdo->prepare(
        "SELECT DATE_FORMAT(log_time, '%H.%i') AS time, amount_ml AS amount
         FROM water_logs
         WHERE user_id = ? AND log_date = ?
         ORDER BY id"
    );
    $logsQuery->execute([$userId, $today]);
    $logs = array_map(
        static fn(array $log): array => ['time' => $log['time'], 'amount' => (int) $log['amount']],
        $logsQuery->fetchAll()
    );

    return [
        'email' => $user['email'],
        'profile' => [
            'name' => $user['name'],
            'gender' => $user['gender'],
            'age' => (int) $user['age'],
            'weight' => (float) $user['weight'],
            'activity' => $user['activity'],
            'wake' => substr($user['wake_time'], 0, 5),
            'sleep' => substr($user['sleep_time'], 0, 5),
        ],
        'consumed' => array_sum(array_column($logs, 'amount')),
        'logs' => $logs,
        'reminder' => [
            'enabled' => $user['is_enabled'] === null ? true : (bool) $user['is_enabled'],
            'start' => $user['start_time'] === null ? '07:00' : substr($user['start_time'], 0, 5),
            'end' => $user['end_time'] === null ? '21:00' : substr($user['end_time'], 0, 5),
            'interval' => $user['interval_hours'] === null ? 2 : (int) $user['interval_hours'],
        ],
    ];
}

$cookieOptions = [
    'httponly' => true,
    'secure' => isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'samesite' => 'Lax',
    'path' => '/',
];
session_set_cookie_params($cookieOptions);
session_start();

try {
    $action = $_GET['action'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $pdo = connectDatabase();

    if ($action === 'me') {
        if ($method !== 'GET') {
            throw new ApiException('Metode permintaan tidak diizinkan.', 405);
        }
        if (!isset($_SESSION['user_id'])) {
            respond(['authenticated' => false]);
        }
        $account = accountResponse($pdo, (int) $_SESSION['user_id']);
        if ($account === null) {
            $_SESSION = [];
            session_destroy();
            respond(['authenticated' => false]);
        }
        respond(['authenticated' => true, 'account' => $account]);
    }

    if ($action === 'register') {
        if ($method !== 'POST') {
            throw new ApiException('Metode permintaan tidak diizinkan.', 405);
        }
        $data = requestData();
        $name = is_string($data['name'] ?? null) ? trim($data['name']) : '';
        $email = is_string($data['email'] ?? null) ? strtolower(trim($data['email'])) : '';
        $password = is_string($data['password'] ?? null) ? $data['password'] : '';
        if ($name === '' || strlen($name) > 45 || !filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 120) {
            throw new ApiException('Nama atau format email tidak valid.');
        }
        if (strlen($password) < 8 || strlen($password) > 72) {
            throw new ApiException('Kata sandi harus terdiri dari 8 sampai 72 karakter.');
        }

        $pdo->beginTransaction();
        try {
            $insertUser = $pdo->prepare(
                "INSERT INTO users (name, email, password_hash, gender, age, weight, activity, wake_time, sleep_time, daily_target_ml)
                 VALUES (?, ?, ?, 'Perempuan', 25, 60, 'Sedang', '06:00:00', '22:00:00', ?)"
            );
            $insertUser->execute([$name, $email, password_hash($password, PASSWORD_DEFAULT), dailyTarget(25, 60, 'Sedang')]);
            $userId = (int) $pdo->lastInsertId();
            $insertReminder = $pdo->prepare(
                'INSERT INTO reminder_settings (user_id, is_enabled, start_time, end_time, interval_hours)
                 VALUES (?, 1, ?, ?, 2)'
            );
            $insertReminder->execute([$userId, '07:00:00', '21:00:00']);
            $pdo->commit();
        } catch (PDOException $exception) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ($exception->getCode() === '23000') {
                throw new ApiException('Email ini sudah terdaftar. Silakan masuk.', 409);
            }
            throw $exception;
        }

        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        respond(['account' => accountResponse($pdo, $userId)], 201);
    }

    if ($action === 'login') {
        if ($method !== 'POST') {
            throw new ApiException('Metode permintaan tidak diizinkan.', 405);
        }
        $data = requestData();
        $email = is_string($data['email'] ?? null) ? strtolower(trim($data['email'])) : '';
        $password = is_string($data['password'] ?? null) ? $data['password'] : '';
        $statement = $pdo->prepare('SELECT id, password_hash FROM users WHERE email = ?');
        $statement->execute([$email]);
        $user = $statement->fetch();
        if (!$user || !password_verify($password, $user['password_hash'])) {
            throw new ApiException('Email atau kata sandi tidak sesuai.', 401);
        }
        session_regenerate_id(true);
        $_SESSION['user_id'] = (int) $user['id'];
        respond(['account' => accountResponse($pdo, (int) $user['id'])]);
    }

    if ($action === 'logout') {
        if ($method !== 'POST') {
            throw new ApiException('Metode permintaan tidak diizinkan.', 405);
        }
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $cookieOptions['path'],
                'secure' => $cookieOptions['secure'],
                'httponly' => $cookieOptions['httponly'],
                'samesite' => $cookieOptions['samesite'],
            ]);
        }
        session_destroy();
        respond(['ok' => true]);
    }

    if (!in_array($method, ['POST', 'PUT'], true)) {
        throw new ApiException('Metode permintaan tidak diizinkan.', 405);
    }
    $userId = currentUserId();
    $data = requestData();

    if ($action === 'profile') {
        $name = is_string($data['name'] ?? null) ? trim($data['name']) : '';
        $gender = $data['gender'] ?? null;
        $activity = $data['activity'] ?? null;
        $age = $data['age'] ?? null;
        $weight = $data['weight'] ?? null;
        $wake = $data['wake'] ?? null;
        $sleep = $data['sleep'] ?? null;
        if ($name === '' || strlen($name) > 45 ||
            !in_array($gender, ['Perempuan', 'Laki-laki'], true) ||
            !in_array($activity, ['Rendah', 'Sedang', 'Tinggi'], true) ||
            !is_int($age) || $age < 13 || $age > 110 ||
            (!is_int($weight) && !is_float($weight)) || $weight < 25 || $weight > 250 ||
            !validTime($wake) || !validTime($sleep)) {
            throw new ApiException('Data profil tidak valid.');
        }
        $update = $pdo->prepare(
            'UPDATE users
             SET name = ?, gender = ?, age = ?, weight = ?, activity = ?,
                 wake_time = ?, sleep_time = ?, daily_target_ml = ?
             WHERE id = ?'
        );
        $update->execute([
            $name, $gender, $age, $weight, $activity,
            "{$wake}:00", "{$sleep}:00", dailyTarget($age, (float) $weight, $activity), $userId,
        ]);
    } elseif ($action === 'water') {
        $amount = $data['amount'] ?? null;
        if (!is_int($amount) || $amount < 1 || $amount > 3000) {
            throw new ApiException('Jumlah air harus antara 1 dan 3000 ml.');
        }
        $now = new DateTimeImmutable('now', new DateTimeZone('Asia/Jakarta'));
        $insert = $pdo->prepare(
            "INSERT INTO water_logs (user_id, log_date, log_time, amount_ml, drink_type)
             VALUES (?, ?, ?, ?, 'Air putih')"
        );
        $insert->execute([$userId, $now->format('Y-m-d'), $now->format('H:i:s'), $amount]);
    } elseif ($action === 'reminder') {
        $enabled = $data['enabled'] ?? null;
        $start = $data['start'] ?? null;
        $end = $data['end'] ?? null;
        $interval = $data['interval'] ?? null;
        if (!is_bool($enabled) || !validTime($start) || !validTime($end) || $end <= $start ||
            !is_int($interval) || !in_array($interval, [1, 2, 3, 4], true)) {
            throw new ApiException('Pengaturan pengingat tidak valid.');
        }
        $upsert = $pdo->prepare(
            'INSERT INTO reminder_settings (user_id, is_enabled, start_time, end_time, interval_hours)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled),
                 start_time = VALUES(start_time), end_time = VALUES(end_time),
                 interval_hours = VALUES(interval_hours)'
        );
        $upsert->execute([$userId, $enabled ? 1 : 0, "{$start}:00", "{$end}:00", $interval]);
    } else {
        throw new ApiException('Permintaan tidak dikenal.', 404);
    }

    respond(['account' => accountResponse($pdo, $userId)]);
} catch (ApiException $exception) {
    respond(['error' => $exception->getMessage()], $exception->status);
} catch (Throwable $exception) {
    error_log((string) $exception);
    respond(['error' => 'Server tidak dapat memproses permintaan. Periksa koneksi database Laragon.'], 500);
}
