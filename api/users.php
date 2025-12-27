<?php
require_once 'db.php';

class Users
{
    private $db;
    private $table = 'users';

    public function __construct()
    {
        $this->db = new Database();
        if (session_status() === PHP_SESSION_NONE) {
            session_start();
        }
    }

    public function emailExistsExcludeId($email, $id)
    {
        $users = $this->db->findAll($this->table, 'email = ? AND id != ?', [$email, $id]);
        return !empty($users);
    }

    public function usernameExistsExcludeId($username, $id)
    {
        if (!$username) return false;
        $users = $this->db->findAll($this->table, 'username = ? AND id != ?', [$username, $id]);
        return !empty($users);
    }
    
    public function login($username, $password)
    {
        $users = $this->db->findAll($this->table, '(email = ? OR username = ?) AND status = ?', [$username, $username, 'active']);

        if (!empty($users)) {
            $user = $users[0];
            if (password_verify($password, $user['password'])) {
                $_SESSION['user_id'] = $user['id'];
                $_SESSION['user_email'] = $user['email'];
                $_SESSION['user_role'] = $user['role'] ?? 'user';
                $_SESSION['user_name'] = $user['fullname'];
                $_SESSION['user_username'] = $user['username'] ?? '';
                $_SESSION['logged_in'] = true;
                $_SESSION['login_time'] = time();

                unset($user['password']);
                return $user;
            }
        }
        return false;
    }

    public function logout()
    {
        $_SESSION = array();
        if (ini_get("session.use_cookies")) {
            $params = session_get_cookie_params();
            setcookie(
                session_name(),
                '',
                time() - 42000,
                $params["path"],
                $params["domain"],
                $params["secure"],
                $params["httponly"]
            );
        }
        session_destroy();
        return true;
    }
    
    public function register($data)
    {
        if ($this->emailExists($data['email'])) {
            return false;
        }

        if (isset($data['username']) && $this->usernameExists($data['username'])) {
            return false;
        }

        $data['password'] = password_hash($data['password'], PASSWORD_DEFAULT);
        $data['created_at'] = date('Y-m-d H:i:s');
        $data['email_verified'] = 0;
        $data['verification_token'] = bin2hex(random_bytes(32));
        $data['role'] = $data['role'] ?? 'user';
        $data['status'] = 'active';

        return $this->db->save($this->table, $data);
    }

    public function forgotPassword($username)
    {
        $users = $this->db->findAll($this->table, 'email = ? OR username = ?', [$username, $username]);

        if (!empty($users)) {
            $token = bin2hex(random_bytes(32));
            $expiry = date('Y-m-d H:i:s', strtotime('+1 hour'));

            $data = [
                'reset_token' => $token,
                'reset_expires' => $expiry
            ];

            $this->db->save($this->table, $data, $users[0]['id']);
            return $token;
        }
        return false;
    }

    public function resetPassword($token, $newPassword)
    {
        $users = $this->db->query("SELECT id FROM {$this->table} WHERE reset_token = ? AND reset_expires > NOW()", [$token]);

        if (!empty($users)) {
            $data = [
                'password' => password_hash($newPassword, PASSWORD_DEFAULT),
                'reset_token' => null,
                'reset_expires' => null
            ];

            return $this->db->save($this->table, $data, $users[0]['id']);
        }
        return false;
    }

    public function confirmEmail($token)
    {
        $data = [
            'email_verified' => 1,
            'verification_token' => null
        ];

        return $this->db->execute("UPDATE {$this->table} SET email_verified = 1, verification_token = NULL WHERE verification_token = ?", [$token]);
    }

    public function updateProfile($userId, $data)
    {
        unset($data['password']);
        $data['updated_at'] = date('Y-m-d H:i:s');
        return $this->db->save($this->table, $data, $userId);
    }

    public function changePassword($userId, $oldPassword, $newPassword)
    {
        $user = $this->db->find($this->table, $userId);

        if ($user && password_verify($oldPassword, $user['password'])) {
            $data = [
                'password' => password_hash($newPassword, PASSWORD_DEFAULT),
                'updated_at' => date('Y-m-d H:i:s')
            ];

            return $this->db->save($this->table, $data, $userId);
        }
        return false;
    }

    public function delete($id)
    {
        $userId = $_SESSION['user_id'] ?? null;
        return $this->db->delete($this->table, $id, $userId);
    }

    public function getAll()
    {
        return $this->db->query("SELECT id, fullname, username, email, role, created_at, email_verified, status FROM {$this->table} ORDER BY created_at DESC");
    }

    public function getById($id)
    {
        $user = $this->db->find($this->table, $id);
        if ($user) {
            unset($user['password']);
        }
        return $user;
    }

    public function getByEmail($email)
    {
        $users = $this->db->findAll($this->table, 'email = ?', [$email]);
        if (!empty($users)) {
            unset($users[0]['password']);
            return $users[0];
        }
        return null;
    }

    public function getUserMenu()
    {
        if (!$this->isLoggedIn()) return [];

        $user = $this->getCurrentUser();
        if (!$user) return [];

        $role = $user['role'] ?? 'user';

        $baseMenus = [
            'user' => [
                ['type' => 'single', 'href' => '/dashboard', 'icon' => 'bi-speedometer2', 'name' => 'Dashboard'],
            ],
            'admin' => [
                ['type' => 'group', 'href' => '/users', 'icon' => 'bi-person', 'name' => 'Users', 'add' => '/users/save'],
                ['type' => 'group', 'href' => '/products', 'icon' => 'bi-cart', 'name' => 'Products', 'badge' => '100', 'add' => '/products/save']
            ],
            'superadmin' => [
                ['type' => 'group', 'href' => '/categories', 'icon' => 'bi-tags', 'name' => 'Categories', 'add' => '/categories/save'],
                ['type' => 'dropdown', 'icon' => 'bi-gear', 'name' => 'System', 'items' => [
                    ['href' => '/extensions', 'icon' => 'bi-puzzle', 'name' => 'Extensions'],
                    ['href' => '/settings', 'icon' => 'bi-gear', 'name' => 'Settings'],
                    ['href' => '/logs', 'icon' => 'bi-file-text', 'name' => 'System Logs']
                ]]
            ]
        ];

        $hierarchy = [
            'user' => ['user'],
            'admin' => ['user', 'admin'],
            'superadmin' => ['user', 'admin', 'superadmin']
        ];

        $menu = [];
        $roles = $hierarchy[$role] ?? ['user'];

        foreach ($roles as $inheritedRole) {
            if (isset($baseMenus[$inheritedRole])) {
                $menu = array_merge($menu, $baseMenus[$inheritedRole]);
            }
        }

        return $menu;
    }

    public function getByUsername($username)
    {
        $users = $this->db->findAll($this->table, 'username = ?', [$username]);
        if (!empty($users)) {
            unset($users[0]['password']);
            return $users[0];
        }
        return null;
    }

    public function emailExists($email)
    {
        $users = $this->db->findAll($this->table, 'email = ?', [$email]);
        return !empty($users);
    }

    public function usernameExists($username)
    {
        $users = $this->db->findAll($this->table, 'username = ?', [$username]);
        return !empty($users);
    }

    public function isLoggedIn()
    {
        return isset($_SESSION['logged_in']) && $_SESSION['logged_in'] === true && isset($_SESSION['user_id']);
    }

    public function getCurrentUser()
    {
        if (isset($_SESSION['user_id'])) {
            return $this->getById($_SESSION['user_id']);
        }
        return null;
    }

    public function hasRole($role)
    {
        return isset($_SESSION['user_role']) && $_SESSION['user_role'] === $role;
    }

    public function isAdmin()
    {
        return $this->hasRole('admin');
    }

    public function activate($id)
    {
        $data = [
            'status' => 'active',
            'updated_at' => date('Y-m-d H:i:s')
        ];
        return $this->db->save($this->table, $data, $id);
    }

    public function deactivate($id)
    {
        $data = [
            'status' => 'inactive',
            'updated_at' => date('Y-m-d H:i:s')
        ];
        return $this->db->save($this->table, $data, $id);
    }

    public function sessionTimeout($minutes = 30)
    {
        if (isset($_SESSION['login_time'])) {
            if ((time() - $_SESSION['login_time']) > ($minutes * 60)) {
                $this->logout();
                return true;
            }
            $_SESSION['login_time'] = time();
        }
        return false;
    }
}
