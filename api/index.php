<?php
session_start();
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Table');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

require_once 'users.php';
require_once 'db.php';

class API
{
    private $users;
    private $db;

    public function __construct()
    {
        $this->users = new Users();
        $this->db = new Database();
    }

    private function requireAuth()
    {
        if (!$this->users->isLoggedIn()) {
            $this->error('Authentication required', 401);
            return false;
        }
        return true;
    }

    public function handleRequest()
    {
        $method = $_SERVER['REQUEST_METHOD'];
        $table = $_SERVER['HTTP_X_TABLE'] ?? '';
        $path = $_GET['path'] ?? '';

        $publicPaths = ['auth/login', 'auth/register', 'auth/check'];
        if ($path && in_array($path, $publicPaths)) {
            return $this->handleAuth($method, $path);
        }

        if (!$this->users->isLoggedIn()) {
            $this->error('Authentication required', 401);
            return;
        }

        if ($path === 'auth/logout') {
            $this->users->logout();
            return $this->success(['message' => 'Logout successful']);
        }

        if ($path === 'user/menu') {
            return $this->success(['menu' => $this->users->getUserMenu()]);
        }

        if ($path === 'bulk-action') {
            return $this->handleBulkAction($method);
        }

        if (!$table) {
            return $this->error('Table not specified', 400);
        }

        return $this->handleTable($method, $table);
    }

    private function handleAuth($method, $path)
    {
        if ($method === 'GET' && $path === 'auth/check') {
            return $this->success(['logged_in' => $this->users->isLoggedIn()]);
        }

        if ($method === 'POST') {
            $data = $this->getRequestData();

            switch ($path) {
                case 'auth/login':
                    $username = $data['username'] ?? $data['email'] ?? '';
                    $password = $data['password'] ?? '';

                    if (!$username || !$password) {
                        return $this->error('Username/Email and password required');
                    }

                    $user = $this->users->login($username, $password);
                    if ($user) {
                        return $this->success(['message' => 'Login successful', 'user' => $user]);
                    } else {
                        return $this->error('Invalid credentials', 401);
                    }
                    
                case 'auth/register':
                    $required = ['fullname', 'email', 'password'];
                    foreach ($required as $field) {
                        if (!isset($data[$field]) || empty($data[$field])) {
                            return $this->error("$field is required");
                        }
                    }

                    if ($this->users->emailExists($data['email'])) {
                        return $this->error('Email already exists');
                    }

                    if (isset($data['username']) && $this->users->usernameExists($data['username'])) {
                        return $this->error('Username already exists');
                    }

                    $result = $this->users->register($data);
                    return $result ? $this->success(['message' => 'Registration successful']) : $this->error('Registration failed');
            }
        }

        return $this->error('Method not allowed', 405);
    }

    private function handleTable($method, $table)
    {
        switch ($method) {
            case 'GET':
                return $this->handleTableGet($table);
            case 'POST':
                return $this->handleTablePost($table);
            case 'PUT':
                return $this->handleTablePut($table);
            case 'DELETE':
                return $this->handleTableDelete($table);
            default:
                return $this->error('Method not allowed', 405);
        }
    }

    private function handleTableGet($table)
    {
        $id = $_GET['id'] ?? null;

        if ($id) {
            $item = $this->db->find($table, $id);
            if ($table === 'users' && $item) {
                unset($item['password']);
            }
            return $item ? $this->success($item) : $this->error('Item not found', 404);
        }

        $page = (int)($_GET['page'] ?? 1);
        $limit = (int)($_GET['limit'] ?? 25);
        $search = $_GET['search'] ?? '';
        $searchTo = $_GET['search_to'] ?? '';
        $searchColumn = $_GET['search_column'] ?? 'all';
        $comparisonOperator = $_GET['comparison_operator'] ?? 'LIKE';
        $sortColumn = $_GET['sort_column'] ?? null;
        $sortDirection = $_GET['sort_direction'] ?? 'asc';
        $filters = json_decode($_GET['filters'] ?? '{}', true) ?: [];

        if ($limit > 100) $limit = 100;
        if ($page < 1) $page = 1;

        $result = $this->db->findWithPagination(
            $table,
            $page,
            $limit,
            $search,
            $searchTo,
            $searchColumn,
            $comparisonOperator,
            $sortColumn,
            $sortDirection,
            $filters
        );

        if ($table === 'users') {
            $result['records'] = array_map(function ($item) {
                unset($item['password']);
                return $item;
            }, $result['records']);
        }

        return $this->success($result);
    }

    private function handleTablePost($table)
    {
        try {
            $data = $_POST;
            $files = $_FILES ?? null;
            $id = $data['id'] ?? null;
            $isUpdate = !empty($id);

            if ($table === 'users') {
                if (isset($data['password']) && !empty($data['password'])) {
                    $data['password'] = password_hash($data['password'], PASSWORD_DEFAULT);
                } elseif ($id) {
                    unset($data['password']);
                }
            }

            $result = $this->db->saveWithImages($table, $data, $id, $files);

            if ($result) {
                $recordId = $id ?: $this->db->lastInsertId();
                $record = $this->db->find($table, $recordId);

                if ($table === 'users' && $record) {
                    unset($record['password']);
                }

                return $this->success([
                    'message' => 'Data saved successfully',
                    'record' => $record,
                    'operation' => $isUpdate ? 'update' : 'create',
                    'id' => $recordId
                ]);
            }

            return $this->error('Failed to save data');
        } catch (Exception $e) {
            return $this->error('Failed to save data: ' . $e->getMessage());
        }
    }

    private function handleTablePut($table)
    {
        try {
            $data = $this->getRequestData();
            $id = $_GET['id'] ?? null;

            if (!$id) return $this->error('ID required');

            if ($table === 'users') {
                if (isset($data['password']) && !empty($data['password'])) {
                    $data['password'] = password_hash($data['password'], PASSWORD_DEFAULT);
                } else {
                    unset($data['password']);
                }
            }

            $result = $this->db->save($table, $data, $id);

            if ($result) {
                $record = $this->db->find($table, $id);

                if ($table === 'users' && $record) {
                    unset($record['password']);
                }

                return $this->success([
                    'message' => 'Data updated successfully',
                    'record' => $record,
                    'operation' => 'update',
                    'id' => $id
                ]);
            }

            return $this->error('Failed to update data');
        } catch (Exception $e) {
            return $this->error('Failed to update data: ' . $e->getMessage());
        }
    }

    private function handleTableDelete($table)
    {
        $id = $_GET['id'] ?? null;
        if (!$id) return $this->error('ID required');

        $data = $this->getRequestData();
        $status = $data['status'] ?? 'deleted';
        $userId = $_SESSION['user_id'] ?? null;

        if ($status === 'deleted') {
            $result = $this->db->delete($table, $id, $userId);
        } else {
            $updateData = ['status' => $status, 'updated_at' => date('Y-m-d H:i:s')];
            if ($userId && $this->db->hasColumn($table, 'updated_by')) {
                $updateData['updated_by'] = $userId;
            }
            $result = $this->db->save($table, $updateData, $id);
        }

        if ($result) {
            $record = null;
            if ($status !== 'deleted') {
                $record = $this->db->find($table, $id, true);
                if ($table === 'users' && $record) {
                    unset($record['password']);
                }
            }

            $messages = [
                'deleted' => 'Item deleted successfully',
                'inactive' => 'Item deactivated successfully',
                'active' => 'Item activated successfully'
            ];

            return $this->success([
                'message' => $messages[$status] ?? 'Status updated successfully',
                'record' => $record,
                'operation' => $status === 'deleted' ? 'delete' : 'update',
                'id' => $id,
                'status' => $status
            ]);
        }

        return $this->error('Failed to update item');
    }

    private function handleBulkAction($method)
    {
        if ($method !== 'POST') {
            return $this->error('Method not allowed', 405);
        }

        $data = $this->getRequestData();
        $table = $data['table'] ?? '';
        $action = $data['action'] ?? '';
        $ids = $data['ids'] ?? [];

        if (!$table || !$action || empty($ids)) {
            return $this->error('Missing required parameters');
        }

        if (!is_array($ids)) {
            return $this->error('IDs must be an array');
        }

        $userId = $_SESSION['user_id'] ?? null;
        $successCount = 0;
        $failCount = 0;
        $updatedRecords = [];

        foreach ($ids as $id) {
            $result = false;

            switch ($action) {
                case 'activate':
                    $updateData = ['status' => 'active', 'updated_at' => date('Y-m-d H:i:s')];
                    if ($userId && $this->db->hasColumn($table, 'updated_by')) {
                        $updateData['updated_by'] = $userId;
                    }
                    $result = $this->db->save($table, $updateData, $id);
                    break;

                case 'inactivate':
                    $updateData = ['status' => 'inactive', 'updated_at' => date('Y-m-d H:i:s')];
                    if ($userId && $this->db->hasColumn($table, 'updated_by')) {
                        $updateData['updated_by'] = $userId;
                    }
                    $result = $this->db->save($table, $updateData, $id);
                    break;

                case 'delete':
                    $result = $this->db->delete($table, $id, $userId);
                    break;

                default:
                    $failCount++;
                    continue 2;
            }

            if ($result) {
                $successCount++;
                if ($action !== 'delete') {
                    $record = $this->db->find($table, $id, true);
                    if ($table === 'users' && $record) {
                        unset($record['password']);
                    }
                    if ($record) {
                        $updatedRecords[] = $record;
                    }
                } else {
                    $updatedRecords[] = ['id' => $id, 'status' => 'deleted'];
                }
            } else {
                $failCount++;
            }
        }

        $messages = [
            'activate' => "Successfully activated $successCount items",
            'inactivate' => "Successfully deactivated $successCount items",
            'delete' => "Successfully deleted $successCount items"
        ];

        $message = $messages[$action] ?? "Action completed";
        if ($failCount > 0) {
            $message .= ", $failCount failed";
        }

        return $this->success([
            'message' => $message,
            'success_count' => $successCount,
            'fail_count' => $failCount,
            'updated_records' => $updatedRecords,
            'operation' => 'bulk_' . $action
        ]);
    }

    private function getRequestData()
    {
        $input = file_get_contents('php://input');
        $data = json_decode($input, true);
        return ($data && json_last_error() === JSON_ERROR_NONE) ? $data : $_POST;
    }

    private function success($data = null, $message = null)
    {
        $response = ['success' => true];
        if ($message) $response['message'] = $message;
        if ($data) $response['data'] = $data;
        echo json_encode($response);
        exit;
    }

    private function error($message, $code = 400)
    {
        http_response_code($code);
        echo json_encode(['success' => false, 'message' => $message]);
        exit;
    }
}

$api = new API();
$api->handleRequest();
