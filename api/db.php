<?php
class Database
{
    private $conn;
    private $host;
    private $username;
    private $password;
    private $database;

    public function __construct($host = 'localhost', $username = 'root', $password = '', $database = 'xepanel')
    {
        $this->host = $host;
        $this->username = $username;
        $this->password = $password;
        $this->database = $database;
        $this->connect();
    }

    private function connect()
    {
        $this->conn = new mysqli($this->host, $this->username, $this->password, $this->database);
        if ($this->conn->connect_error) {
            die("Connection failed: " . $this->conn->connect_error);
        }
        $this->conn->set_charset("utf8");
    }

    public function findWithPagination($table, $page = 1, $limit = 25, $search = '', $searchTo = '', $searchColumn = 'all', $comparisonOperator = 'LIKE', $sortColumn = null, $sortDirection = 'asc', $filters = [], $includeDeleted = false)
    {
        $limit = min(max(1, (int)$limit), 100);
        $page = max(1, (int)$page);
        $offset = ($page - 1) * $limit;

        $baseWhere = [];
        $params = [];
        $types = '';

        if (!$includeDeleted && $this->hasColumn($table, 'status')) {
            $baseWhere[] = "status != 'deleted'";
        }

        if (($search || $comparisonOperator === 'IS NULL' || $comparisonOperator === 'IS NOT NULL') && $searchColumn) {
            if ($searchColumn === 'all') {
                $columns = $this->getTableColumns($table);
                $searchConditions = [];
                foreach ($columns as $col) {
                    if (!in_array($col, ['id', 'created_at', 'updated_at', 'password', 'reset_token'])) {
                        $condition = $this->buildSearchCondition($col, $search, $searchTo, $comparisonOperator, $params, $types);
                        if ($condition) {
                            $searchConditions[] = $condition;
                        }
                    }
                }
                if ($searchConditions) {
                    $baseWhere[] = '(' . implode(' OR ', $searchConditions) . ')';
                }
            } else {
                $condition = $this->buildSearchCondition($searchColumn, $search, $searchTo, $comparisonOperator, $params, $types);
                if ($condition) {
                    $baseWhere[] = $condition;
                }
            }
        }

        if ($filters) {
            foreach ($filters as $field => $value) {
                if ($value === null || $value === '') continue;

                if ($field === 'created_at' && is_array($value)) {
                    if (isset($value['start'])) {
                        $baseWhere[] = "`$field` >= ?";
                        $params[] = $value['start'];
                        $types .= 's';
                    }
                    if (isset($value['end'])) {
                        $baseWhere[] = "`$field` <= ?";
                        $params[] = $value['end'];
                        $types .= 's';
                    }
                } elseif ($field === 'sell_price' && is_array($value)) {
                    if (isset($value['min'])) {
                        $baseWhere[] = "`$field` >= ?";
                        $params[] = $value['min'];
                        $types .= 'd';
                    }
                    if (isset($value['max'])) {
                        $baseWhere[] = "`$field` <= ?";
                        $params[] = $value['max'];
                        $types .= 'd';
                    }
                } else {
                    $baseWhere[] = "`$field` = ?";
                    $params[] = $value;
                    $types .= 's';
                }
            }
        }

        $whereClause = $baseWhere ? 'WHERE ' . implode(' AND ', $baseWhere) : '';

        $orderClause = '';
        if ($sortColumn) {
            $direction = strtoupper($sortDirection) === 'DESC' ? 'DESC' : 'ASC';
            $orderClause = "ORDER BY `$sortColumn` $direction";
        }

        $countSql = "SELECT COUNT(*) as total FROM `$table` $whereClause";
        $stmt = $this->conn->prepare($countSql);
        if ($types) {
            $stmt->bind_param($types, ...$params);
        }
        $stmt->execute();
        $total = $stmt->get_result()->fetch_assoc()['total'];
        $stmt->close();

        $dataSql = "SELECT * FROM `$table` $whereClause $orderClause LIMIT ? OFFSET ?";
        $stmt = $this->conn->prepare($dataSql);
        $params[] = $limit;
        $params[] = $offset;
        $types .= 'ii';
        if ($types) {
            $stmt->bind_param($types, ...$params);
        }
        $stmt->execute();
        $records = $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
        $stmt->close();

        return [
            'records' => $records,
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'pages' => ceil($total / $limit)
        ];
    }


    private function buildSearchCondition($column, $search, $searchTo, $operator, &$params, &$types)
    {
        switch ($operator) {
            case 'LIKE':
                $params[] = "%$search%";
                $types .= 's';
                return "`$column` LIKE ?";

            case '=':
                $params[] = $search;
                $types .= 's';
                return "`$column` = ?";

            case '!=':
                $params[] = $search;
                $types .= 's';
                return "`$column` != ?";

            case '>':
                $params[] = $search;
                $types .= 's';
                return "`$column` > ?";

            case '<':
                $params[] = $search;
                $types .= 's';
                return "`$column` < ?";

            case '>=':
                $params[] = $search;
                $types .= 's';
                return "`$column` >= ?";

            case '<=':
                $params[] = $search;
                $types .= 's';
                return "`$column` <= ?";

            case 'BETWEEN':
                if ($search && $searchTo) {
                    $params[] = $search;
                    $params[] = $searchTo;
                    $types .= 'ss';
                    return "`$column` BETWEEN ? AND ?";
                }
                return null;

            case 'IS NULL':
                return "`$column` IS NULL OR `$column` = ''";

            case 'IS NOT NULL':
                return "`$column` IS NOT NULL AND `$column` != ''";

            default:
                $params[] = "%$search%";
                $types .= 's';
                return "`$column` LIKE ?";
        }
    }

    private function getTableColumns($table)
    {
        static $cache = [];
        if (isset($cache[$table])) {
            return $cache[$table];
        }

        $result = $this->conn->query("SHOW COLUMNS FROM `$table`");
        $columns = [];
        while ($row = $result->fetch_assoc()) {
            $columns[] = $row['Field'];
        }
        $cache[$table] = $columns;
        return $columns;
    }

    public function save($table, $data, $id = null)
    {
        try {
            $data = $this->sanitizeData($data);
            if (isset($data['id'])) {
                $id = $data['id'];
                unset($data['id']);
            }

            if ($id) {
                $result = $this->update($table, $data, $id);
                if (!$result) {
                    throw new Exception("Failed to update record with ID $id in table $table");
                }
            } else {
                $result = $this->insert($table, $data);
                if (!$result) {
                    throw new Exception("Failed to insert new record in table $table");
                }
            }
            return true;
        } catch (Exception $e) {
            error_log("Database save error: " . $e->getMessage());
            throw $e;
        }
    }

    public function saveWithImages($table, $data, $id = null, $files = null)
    {
        try {
            $result = $this->save($table, $data, $id);
            if (!$result) return false;

            if (!$id) {
                $id = $this->lastInsertId();
            }

            if ($files) {
                foreach ($files as $fieldName => $fileData) {
                    if ($this->hasColumn($table, $fieldName) && !empty($fileData['tmp_name'])) {
                        $processedImages = $this->processImages($fileData, $table, $id);
                        if ($processedImages) {
                            $updateData = [$fieldName => $processedImages];
                            $this->update($table, $updateData, $id);
                        }
                    }
                }
            }

            return true;
        } catch (Exception $e) {
            error_log("Database saveWithImages error: " . $e->getMessage());
            throw $e;
        }
    }

    private function update($table, $data, $id)
    {
        if (empty($data)) {
            throw new Exception("No data provided for update");
        }

        $existingRecord = $this->find($table, $id, true);
        if (!$existingRecord) {
            throw new Exception("Record with ID $id does not exist in table $table");
        }

        $set = '`' . implode('` = ?, `', array_keys($data)) . '` = ?';
        $sql = "UPDATE `$table` SET $set WHERE id = ?";

        $stmt = $this->conn->prepare($sql);
        if (!$stmt) {
            throw new Exception("Prepare failed: " . $this->conn->error);
        }

        $values = array_values($data);
        $values[] = $id;
        $types = str_repeat('s', count($values));

        if (!$stmt->bind_param($types, ...$values)) {
            throw new Exception("Bind param failed: " . $stmt->error);
        }

        if (!$stmt->execute()) {
            $error = $stmt->error;
            $stmt->close();
            throw new Exception("Execute failed: " . $error);
        }

        $stmt->close();
        return true;
    }

    private function insert($table, $data)
    {
        $filteredData = array_filter($data, function ($value) {
            return !($value === null || $value === '');
        });

        if (empty($filteredData)) {
            throw new Exception("No valid data provided for insert");
        }

        $columns = '`' . implode('`, `', array_keys($filteredData)) . '`';
        $placeholders = str_repeat('?,', count($filteredData) - 1) . '?';
        $sql = "INSERT INTO `$table` ($columns) VALUES ($placeholders)";

        $stmt = $this->conn->prepare($sql);
        if (!$stmt) {
            throw new Exception("Prepare failed: " . $this->conn->error);
        }

        $types = str_repeat('s', count($filteredData));
        if (!$stmt->bind_param($types, ...array_values($filteredData))) {
            throw new Exception("Bind param failed: " . $stmt->error);
        }

        if (!$stmt->execute()) {
            $error = $stmt->error;
            $stmt->close();
            throw new Exception("Execute failed: " . $error);
        }

        $stmt->close();
        return true;
    }

    public function delete($table, $id, $userId = null)
    {
        $data = [
            'status' => 'deleted',
            'updated_at' => date('Y-m-d H:i:s')
        ];
        if ($userId && $this->hasColumn($table, 'updated_by')) {
            $data['updated_by'] = $userId;
        }
        return $this->update($table, $data, $id);
    }

    public function find($table, $id, $includeDeleted = false)
    {
        $sql = "SELECT * FROM `$table` WHERE id = ?";
        if (!$includeDeleted && $this->hasColumn($table, 'status')) {
            $sql .= " AND status != 'deleted'";
        }
        $stmt = $this->conn->prepare($sql);
        $stmt->bind_param('i', $id);
        $stmt->execute();
        $result = $stmt->get_result();
        $data = $result->fetch_assoc();
        $stmt->close();
        return $data;
    }

    public function findAll($table, $conditions = '', $params = [], $includeDeleted = false)
    {
        $sql = "SELECT * FROM `$table`";
        $whereClause = '';

        if (!$includeDeleted && $this->hasColumn($table, 'status')) {
            $whereClause = "status != 'deleted'";
        }

        if ($conditions) {
            $whereClause = $whereClause ? "$whereClause AND ($conditions)" : $conditions;
        }

        if ($whereClause) {
            $sql .= " WHERE $whereClause";
        }

        $stmt = $this->conn->prepare($sql);
        if (!empty($params)) {
            $types = str_repeat('s', count($params));
            $stmt->bind_param($types, ...$params);
        }

        $stmt->execute();
        $result = $stmt->get_result();
        $data = $result->fetch_all(MYSQLI_ASSOC);
        $stmt->close();
        return $data;
    }

    private function sanitizeData($data)
    {
        $sanitized = [];
        foreach ($data as $key => $value) {
            if ($value === null || $value === '') {
                $sanitized[$key] = null;
            } elseif (is_array($value) || is_string($value) && json_decode($value)) {
                $json = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_SLASHES);
                $sanitized[$key] = $json;
            } else {
                $sanitized[$key] = $this->conn->real_escape_string(trim($value));
            }
        }
        return $sanitized;
    }
    private $uploadBasePath = 'assets/images/uploads';

    private function processImages($fileData, $table, $recordId)
    {
        $uploadPath = "../{$this->uploadBasePath}/{$table}/{$recordId}";
        if (!is_dir($uploadPath)) mkdir($uploadPath, 0755, true);

        $sizes = [
            'products' => ['thumb' => [100, 100], 'medium' => [300, 300], 'large' => [600, 600]],
            'users' => ['thumb' => [50, 50], 'profile' => [200, 200]],
            'categories' => ['thumb' => [80, 80], 'banner' => [400, 200]]
        ];

        $imageSizes = $sizes[$table] ?? $sizes['products'];
        $processedImages = [];
        $files = is_array($fileData['tmp_name']) ? $fileData['tmp_name'] : [$fileData['tmp_name']];
        $errors = is_array($fileData['error']) ? $fileData['error'] : [$fileData['error']];

        foreach ($files as $i => $tmpPath) {
            if ($errors[$i] === UPLOAD_ERR_OK) {
                $thumbPath = $this->createImageVersions($tmpPath, $uploadPath, $imageSizes, $i, $table, $recordId);
                if ($thumbPath) $processedImages[] = $thumbPath;
            }
        }

        return json_encode($processedImages);
    }

    private function createImageVersions($tmpPath, $uploadPath, $imageSizes, $index = 0, $table = '', $recordId = '')
    {
        $imageId = uniqid() . ($index > 0 ? "_{$index}" : "");
        $thumbData = [];

        foreach ($imageSizes as $sizeName => $dimensions) {
            $filename = "{$imageId}_{$sizeName}.webp";
            $fullPath = "{$uploadPath}/{$filename}";
            $this->resizeToWebp($tmpPath, $fullPath, $dimensions[0], $dimensions[1]);
        }

        $info = getimagesize($tmpPath);
        if ($info) {
            $orgFilename = "{$imageId}_org.webp";
            $orgPath = "{$uploadPath}/{$orgFilename}";
            if ($this->resizeToWebp($tmpPath, $orgPath, $info[0], $info[1])) {
                $thumbData['org'] = "{$recordId}/{$orgFilename}";
            }
        }

        return $thumbData;
    }

    private function resizeToWebp($source, $dest, $width, $height)
    {
        $info = getimagesize($source);
        if (!$info) return false;

        switch ($info['mime']) {
            case 'image/jpeg':
                $img = imagecreatefromjpeg($source);
                break;
            case 'image/png':
                $img = imagecreatefrompng($source);
                break;
            case 'image/gif':
                $img = imagecreatefromgif($source);
                break;
            case 'image/webp':
                $img = imagecreatefromwebp($source);
                break;
            default:
                return false;
        }

        $canvas = imagecreatetruecolor($width, $height);
        imagealphablending($canvas, false);
        imagesavealpha($canvas, true);
        imagecopyresampled($canvas, $img, 0, 0, 0, 0, $width, $height, imagesx($img), imagesy($img));

        $result = imagewebp($canvas, $dest, 85);
        imagedestroy($img);
        imagedestroy($canvas);

        return $result;
    }

    public function hasColumn($table, $column)
    {
        $result = $this->conn->query("SHOW COLUMNS FROM `{$table}` LIKE '{$column}'");
        return $result && $result->num_rows > 0;
    }

    public function query($sql, $params = [])
    {
        $stmt = $this->conn->prepare($sql);
        if (!empty($params)) {
            $types = str_repeat('s', count($params));
            $stmt->bind_param($types, ...$params);
        }

        $stmt->execute();
        $result = $stmt->get_result();
        $data = $result->fetch_all(MYSQLI_ASSOC);
        $stmt->close();
        return $data;
    }

    public function execute($sql, $params = [])
    {
        $stmt = $this->conn->prepare($sql);
        if (!empty($params)) {
            $types = str_repeat('s', count($params));
            $stmt->bind_param($types, ...$params);
        }

        $result = $stmt->execute();
        $stmt->close();
        return $result;
    }

    public function lastInsertId()
    {
        return $this->conn->insert_id;
    }

    public function getConnection()
    {
        return $this->conn;
    }

    public function __destruct()
    {
        if ($this->conn) {
            $this->conn->close();
        }
    }
}
