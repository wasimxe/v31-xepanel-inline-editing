<?php
$action = '';
$isAjax = false;

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (strpos($contentType, 'application/json') !== false) {
        $input = json_decode(file_get_contents('php://input'), true);
        $action = $input['action'] ?? '';
        $isAjax = true;
    }
}

if ($isAjax) {
    header('Content-Type: application/json');

    switch ($action) {
        case 'test_connection':
            echo json_encode(testDatabaseConnection($input));
            break;
        case 'scan_modules':
            echo json_encode(scanCrudModules());
            break;
        case 'install':
            echo json_encode(performInstallation($input));
            break;
    }
    exit;
}

function getCustomSchema($tableName)
{
    $schemas = [
        'users' => [
            'email' => ['unique' => true],
            'username' => ['unique' => true],
            'role' => [
                'type' => "ENUM('user','admin','superadmin')",
                'default' => "'user'"
            ],
            'status' => [
                'type' => "ENUM('active','inactive','deleted')",
                'default' => "'inactive'"
            ],
            'email_verified' => [
                'type' => 'BOOLEAN',
                'nullable' => false,
                'default' => 'FALSE',
                'label' => 'Email Verified',
                'render' => '(value) => value == 1 ? "<i class=\"bi bi-check-circle text-success\" title=\"Verified\"></i>" : "<i class=\"bi bi-x-circle text-danger\" title=\"Not Verified\"></i>"'
            ],
            'verification_token' => [
                'type' => 'VARCHAR(255)',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Verification Token'
            ],
            'last_login_at' => [
                'type' => 'TIMESTAMP',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Last Login',
                'render' => '(value) => value ? new Date(value).toLocaleString() : "Never"'
            ],
            'login_attempts' => [
                'type' => 'TINYINT UNSIGNED',
                'nullable' => false,
                'default' => '0',
                'label' => 'Login Attempts'
            ],
            'locked_until' => [
                'type' => 'TIMESTAMP',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Locked Until'
            ],
            'images' => [
                'type' => 'JSON',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Profile Image'
            ],
            'hide_listing' => ['password', 'verification_token', 'login_attempts', 'locked_until', 'images'],
            '_triggers' => [
                'generate_verification_token' => [
                    'event' => 'BEFORE INSERT',
                    'sql' => "IF NEW.verification_token IS NULL THEN SET NEW.verification_token = MD5(CONCAT(NEW.email, NOW(), RAND())); END IF;"
                ],
                'update_login_attempts' => [
                    'event' => 'BEFORE UPDATE',
                    'sql' => "IF NEW.login_attempts >= 5 AND OLD.login_attempts < 5 THEN SET NEW.locked_until = DATE_ADD(NOW(), INTERVAL 30 MINUTE); END IF;"
                ]
            ],
            '_events' => [
                'cleanup_expired_tokens' => [
                    'schedule' => 'EVERY 1 DAY',
                    'sql' => "UPDATE {TABLE} SET verification_token = NULL WHERE verification_token IS NOT NULL AND created_at < DATE_SUB(NOW(), INTERVAL 1 DAY);"
                ],
                'unlock_expired_accounts' => [
                    'schedule' => 'EVERY 5 MINUTE',
                    'sql' => "UPDATE {TABLE} SET locked_until = NULL, login_attempts = 0 WHERE locked_until IS NOT NULL AND locked_until < NOW();"
                ]
            ],
            '_views' => [
                'non_verified' => "SELECT id, fullname, email, username, role, last_login_at, created_at FROM {TABLE} WHERE status = 'active' AND email_verified = 0",
                'locked_users_view' => "SELECT id, fullname, email, login_attempts, locked_until FROM {TABLE} WHERE locked_until IS NOT NULL"
            ],
            '_procedures' => [
                'reset_user_password' => [
                    'params' => 'IN user_id INT, IN new_password VARCHAR(255)',
                    'sql' => "UPDATE {TABLE} SET password = new_password, verification_token = NULL, login_attempts = 0, locked_until = NULL WHERE id = user_id;"
                ],
                'verify_user_email' => [
                    'params' => 'IN token VARCHAR(255)',
                    'sql' => "UPDATE {TABLE} SET email_verified = 1, verification_token = NULL, status = 'active' WHERE verification_token = token;"
                ],
                'login_attempt' => [
                    'params' => 'IN user_id INT, IN success BOOLEAN',
                    'sql' => "IF success THEN UPDATE {TABLE} SET login_attempts = 0, last_login_at = NOW() WHERE id = user_id; ELSE UPDATE {TABLE} SET login_attempts = login_attempts + 1 WHERE id = user_id; END IF;"
                ]
            ]
        ],
        'products' => [
            'category_id' => [
                'type' => 'INT UNSIGNED',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Category'
            ],
            'images' => [
                'type' => 'JSON',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Product Images'
            ],
            'specifications' => [
                'type' => 'JSON',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Specifications'
            ],
            'size' => [
                'type' => 'VARCHAR(20)',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Product Size'
            ],
            'sku' => [
                'unique' => true,
                'type' => 'VARCHAR(50)'
            ],
            'total_views' => [
                'type' => 'INT UNSIGNED',
                'nullable' => false,
                'default' => '0',
                'label' => 'Total Views'
            ],
            'sales_count' => [
                'type' => 'INT UNSIGNED',
                'nullable' => false,
                'default' => '0',
                'label' => 'Sales Count'
            ],
            'hide_listing' => ['images', 'warranty_unit', 'store_location', 'sku', 'model', 'size', 'weight', 'buy_price', 'warranty_duration', 'description', 'specifications', 'brand'],
            '_indexes' => [
                'idx_products_sku' => ['sku'],
                'idx_products_category' => ['category_id'],
                'idx_search' => ['type' => 'FULLTEXT', 'columns' => ['title', 'brand', 'model']],
            ],
            '_foreign_keys' => [
                'fk_products_category' => ['column' => 'category_id', 'references' => 'categories(id)'],
                'fk_products_created_by' => ['column' => 'created_by', 'references' => 'users(id)'],
                'fk_products_updated_by' => ['column' => 'updated_by', 'references' => 'users(id)'],
            ],
            '_triggers' => [
                'generate_sku' => [
                    'event' => 'BEFORE INSERT',
                    'sql' => "IF NEW.sku IS NULL OR NEW.sku = '' THEN SET NEW.sku = CONCAT(UPPER(LEFT(COALESCE(NEW.brand, 'PRD'), 3)), '-', DATE_FORMAT(NOW(), '%y%m'), '-', UPPER(LEFT(REPLACE(COALESCE(NEW.model, 'MOD'), ' ', ''), 3)), '-', LPAD(ROUND(COALESCE(NEW.weight, 0) * 100), 3, '0'), '-', LPAD(CONNECTION_ID(), 4, '0')); END IF;"
                ]
            ],
            '_events' => [
                'not_featured_anymore' => [
                    'schedule' => 'EVERY 72 HOUR',
                    'sql' => "UPDATE {TABLE} SET display_location = NULL WHERE display_location = 'featured' AND (total_views < 100 OR sales_count < 10) AND created_at < DATE_SUB(NOW(), INTERVAL 30 DAY);"
                ]
            ],
            '_views' => [
                'featured_products_view' => "SELECT id, name, sku, sell_price, quantity, total_views, sales_count FROM {TABLE} WHERE display_location = 'featured' AND status = 'active'",
                'low_stock_products_view' => "SELECT id, name, sku, quantity, category_id FROM {TABLE} WHERE quantity <= 5 AND status = 'active'",
                'bestseller_products_view' => "SELECT id, name, sku, sell_price, sales_count, total_views FROM {TABLE} WHERE status = 'active' ORDER BY sales_count DESC, total_views DESC LIMIT 20"
            ],
            '_functions' => [
                'calculate_profit_margin' => [
                    'params' => 'product_id INT',
                    'returns' => 'DECIMAL(5,2)',
                    'sql' => "DECLARE margin DECIMAL(5,2) DEFAULT 0; SELECT ((sell_price - buy_price) / sell_price) * 100 INTO margin FROM {TABLE} WHERE id = product_id; RETURN COALESCE(margin, 0);"
                ],
            ]
        ],
        'categories' => [
            'parent_id' => [
                'type' => 'INT UNSIGNED',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Parent Category'
            ],
            'slug' => [
                'unique' => true,
                'type' => 'VARCHAR(255) COLLATE utf8mb4_unicode_ci'
            ],
            'featured' => [
                'type' => 'BOOLEAN',
                'default' => 'FALSE'
            ],
            'image' => [
                'type' => 'VARCHAR(255)',
                'nullable' => true,
                'default' => 'NULL',
                'label' => 'Category Image'
            ],
            'hide_listing' => ['slug', 'image', 'meta_title', 'meta_description'],
            '_indexes' => [
                'idx_categories_parent' => ['parent_id'],
            ],
            '_foreign_keys' => [
                'fk_categories_parent' => ['column' => 'parent_id', 'references' => 'categories(id)'],
                'fk_categories_created_by' => ['column' => 'created_by', 'references' => 'users(id)'],
                'fk_categories_updated_by' => ['column' => 'updated_by', 'references' => 'users(id)'],
            ],
            '_triggers' => [
                'generate_slug' => [
                    'event' => 'BEFORE INSERT',
                    'sql' => "IF NEW.slug IS NULL OR NEW.slug = '' THEN SET NEW.slug = LOWER(REPLACE(REPLACE(REPLACE(REPLACE(NEW.name, ' ', '-'), '--', '-'), '---', '-'), '&', 'and')); END IF;"
                ],
                'update_slug' => [
                    'event' => 'BEFORE UPDATE',
                    'sql' => "IF NEW.name != OLD.name AND (NEW.slug IS NULL OR NEW.slug = OLD.slug) THEN SET NEW.slug = LOWER(REPLACE(REPLACE(REPLACE(REPLACE(NEW.name, ' ', '-'), '--', '-'), '---', '-'), '&', 'and')); END IF;"
                ]
            ],
            '_events' => [
                'inactivate_categories' => [
                    'schedule' => 'EVERY 1 WEEK',
                    'sql' => "UPDATE {TABLE} SET status = 'inactive' WHERE id NOT IN (SELECT DISTINCT category_id FROM products WHERE status = 'active') AND parent_id IS NOT NULL;"
                ]
            ],
            '_views' => [
                'only_parent' => "SELECT id, name, slug, featured, status FROM {TABLE} WHERE parent_id IS NULL AND status = 'active'",
                'hierarchy' => "SELECT c1.id, c1.name, c1.slug, c2.name as parent_name FROM {TABLE} c1 LEFT JOIN {TABLE} c2 ON c1.parent_id = c2.id WHERE c1.status = 'active'",
                'only_featured' => "SELECT id, name, slug, image FROM {TABLE} WHERE featured = 1 AND status = 'active'"
            ],
            '_functions' => [
                'total_products_in_category' => [
                    'params' => 'category_id INT',
                    'returns' => 'INT',
                    'sql' => "DECLARE product_count INT DEFAULT 0; SELECT COUNT(*) INTO product_count FROM products WHERE category_id = category_id AND status = 'active'; RETURN product_count;"
                ],
            ],
            '_procedures' => [
                'move_products_to_another_category' => [
                    'params' => 'IN from_category_id INT, IN to_category_id INT',
                    'sql' => "UPDATE products SET category_id = to_category_id WHERE category_id = from_category_id;"
                ],
                'delete_category_with_all_its_products' => [
                    'params' => 'IN category_id INT',
                    'sql' => "UPDATE {TABLE} SET status = 'deleted' WHERE id = category_id OR parent_id = category_id; UPDATE products SET status = 'deleted' WHERE category_id = category_id;"
                ]
            ]
        ]
    ];

    return $schemas[$tableName] ?? [];
}
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>XePanel CRUD Generator - Installation</title>
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
    <link href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css" rel="stylesheet">
    <style>
        body {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
        }

        .install-container {
            max-width: 900px;
            margin: 2rem auto;
        }

        .card {
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
            border: none;
        }

        .step {
            display: none;
        }

        .step.active {
            display: block;
        }

        .log-output {
            background: #1e1e1e;
            color: #00ff00;
            font-family: monospace;
            height: 300px;
            overflow-y: auto;
            padding: 15px;
        }

        .module-card {
            border: 2px solid #dee2e6;
            transition: all 0.3s;
        }

        .module-card:hover {
            border-color: #0d6efd;
        }

        .module-card.selected {
            border-color: #0d6efd;
            background-color: #f8f9ff;
        }
    </style>
</head>

<body>
    <div class="container install-container">
        <div class="card">
            <div class="card-header bg-primary text-white">
                <h4 class="mb-0"><i class="bi bi-gear-fill"></i> XePanel CRUD Generator</h4>
                <small>Automatic CRUD system generator</small>
            </div>
            <div class="card-body">

                <div class="step active" id="step1">
                    <h5><i class="bi bi-database"></i> Database Configuration</h5>
                    <form id="dbForm">
                        <div class="row">
                            <div class="col-md-6">
                                <div class="mb-3">
                                    <label class="form-label">Database Host</label>
                                    <input type="text" class="form-control" name="host" value="localhost" required>
                                </div>
                            </div>
                            <div class="col-md-6">
                                <div class="mb-3">
                                    <label class="form-label">Database Name</label>
                                    <input type="text" class="form-control" name="database" value="xepanel" required>
                                </div>
                            </div>
                        </div>
                        <div class="row">
                            <div class="col-md-6">
                                <div class="mb-3">
                                    <label class="form-label">Username</label>
                                    <input type="text" class="form-control" name="username" value="root" required>
                                </div>
                            </div>
                            <div class="col-md-6">
                                <div class="mb-3">
                                    <label class="form-label">Password</label>
                                    <input type="password" class="form-control" name="password" value="">
                                </div>
                            </div>
                        </div>
                        <div class="mb-3">
                            <label class="form-label">Table Prefix (optional)</label>
                            <input type="text" class="form-control" name="prefix" value="" placeholder="e.g., wp_, app_">
                        </div>
                        <button type="button" class="btn btn-primary" onclick="testConnection()">
                            <i class="bi bi-check-circle"></i> Test Connection & Continue
                        </button>
                    </form>
                </div>

                <div class="step" id="step2">
                    <h5><i class="bi bi-list-check"></i> Select CRUD Modules to Generate</h5>
                    <div class="alert alert-info">
                        <i class="bi bi-info-circle"></i> Select which form files to process for CRUD generation
                    </div>
                    <div id="modulesList"></div>
                    <div class="mt-4">
                        <button type="button" class="btn btn-secondary" onclick="prevStep()">
                            <i class="bi bi-arrow-left"></i> Previous
                        </button>
                        <button type="button" class="btn btn-primary" onclick="nextStep()">
                            Next <i class="bi bi-arrow-right"></i>
                        </button>
                    </div>
                </div>

                <div class="step" id="step3">
                    <h5><i class="bi bi-gear"></i> Installation Progress</h5>
                    <div class="progress mb-3">
                        <div class="progress-bar progress-bar-striped progress-bar-animated" id="progressBar" style="width: 0%"></div>
                    </div>
                    <div class="log-output rounded" id="logOutput">
                        Ready to install...<br>
                    </div>
                    <div class="mt-3">
                        <button type="button" class="btn btn-secondary" onclick="prevStep()">
                            <i class="bi bi-arrow-left"></i> Previous
                        </button>
                        <button type="button" class="btn btn-success" onclick="startInstallation()" id="installBtn">
                            <i class="bi bi-play-fill"></i> Start Installation
                        </button>
                    </div>
                </div>

                <div class="step" id="step4">
                    <div class="text-center py-4">
                        <i class="bi bi-check-circle-fill text-success" style="font-size: 4rem;"></i>
                        <h4 class="text-success mt-3">Installation Complete!</h4>
                        <p class="text-muted">Your CRUD system has been successfully generated.</p>

                        <div class="alert alert-success text-start mt-4">
                            <h6><i class="bi bi-info-circle"></i> What was created:</h6>
                            <ul class="mb-0" id="createdItems">
                                <li>Database tables with proper relationships</li>
                                <li>Auto-generated listing pages</li>
                                <li>Complete CRUD operations</li>
                            </ul>
                        </div>

                        <div class="mt-4">
                            <a href="/login" class="btn btn-primary btn-lg">
                                <i class="bi bi-house-fill"></i> Launch Application
                            </a>
                            <button class="btn btn-outline-primary btn-lg ms-2" onclick="location.reload()">
                                <i class="bi bi-arrow-clockwise"></i> Run Again
                            </button>
                        </div>
                    </div>
                </div>

            </div>
        </div>
    </div>

    <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
    <script>
        let currentStep = 1;
        let dbConfig = {};
        let selectedModules = [];
        let moduleFields = {};

        function showStep(step) {
            document.querySelectorAll('.step').forEach(s => s.classList.remove('active'));
            document.getElementById(`step${step}`).classList.add('active');
            currentStep = step;
        }

        function nextStep() {
            if (currentStep === 2) {
                const checkboxes = document.querySelectorAll('#modulesList input[type="checkbox"]:checked');
                selectedModules = Array.from(checkboxes).map(cb => cb.value);
                if (selectedModules.length === 0) {
                    alert('Please select at least one module');
                    return;
                }
            }
            if (currentStep < 4) {
                showStep(currentStep + 1);
                if (currentStep === 2) loadModules();
            }
        }

        function prevStep() {
            if (currentStep > 1) {
                showStep(currentStep - 1);
            }
        }

        function testConnection() {
            const form = document.getElementById('dbForm');
            const formData = new FormData(form);
            dbConfig = Object.fromEntries(formData);

            const btn = event.target;
            btn.disabled = true;
            btn.innerHTML = '<i class="spinner-border spinner-border-sm"></i> Testing...';

            fetch(location.pathname, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        action: 'test_connection',
                        ...dbConfig
                    })
                })
                .then(response => response.json())
                .then(data => {
                    if (data.success) {
                        btn.innerHTML = '<i class="bi bi-check-circle"></i> Success!';
                        btn.className = 'btn btn-success';
                        setTimeout(() => nextStep(), 1000);
                    } else {
                        btn.innerHTML = '<i class="bi bi-x-circle"></i> Failed';
                        btn.className = 'btn btn-danger';
                        alert('❌ Connection failed: ' + data.message);
                        setTimeout(() => {
                            btn.disabled = false;
                            btn.innerHTML = '<i class="bi bi-check-circle"></i> Test Connection & Continue';
                            btn.className = 'btn btn-primary';
                        }, 2000);
                    }
                })
                .catch(error => {
                    btn.innerHTML = '<i class="bi bi-x-circle"></i> Error';
                    btn.className = 'btn btn-danger';
                    alert('❌ Connection error: ' + error.message);
                    setTimeout(() => {
                        btn.disabled = false;
                        btn.innerHTML = '<i class="bi bi-check-circle"></i> Test Connection & Continue';
                        btn.className = 'btn btn-primary';
                    }, 2000);
                });
        }

        function loadModules() {
            const container = document.getElementById('modulesList');
            container.innerHTML = '<div class="text-center"><i class="spinner-border"></i> Scanning for modules...</div>';

            fetch(location.pathname, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        action: 'scan_modules'
                    })
                })
                .then(response => response.json())
                .then(data => {
                    if (data.success) {
                        moduleFields = data.modules.reduce((acc, module) => {
                            acc[module.table] = module.fields;
                            return acc;
                        }, {});
                        displayModules(data.modules);
                    } else {
                        container.innerHTML = '<div class="alert alert-danger">Failed to scan modules</div>';
                    }
                });
        }

        function displayModules(modules) {
            const container = document.getElementById('modulesList');
            container.innerHTML = '';

            if (modules.length === 0) {
                container.innerHTML = `
                 <div class="alert alert-warning">
                     <i class="bi bi-exclamation-triangle"></i> No CRUD form files found in pages/ directory
                     <hr>
                     <small>Create files named like <code>categories_save.html</code> with forms having <code>data-table="categories"</code></small>
                 </div>`;
                return;
            }

            modules.forEach(module => {
                const moduleDiv = document.createElement('div');
                moduleDiv.className = 'module-card p-3 mb-3 rounded';
                moduleDiv.innerHTML = `
                 <div class="form-check">
                     <input class="form-check-input" type="checkbox" value="${module.table}" id="module_${module.table}" checked>
                     <label class="form-check-label w-100" for="module_${module.table}">
                         <div class="d-flex justify-content-between align-items-start">
                             <div>
                                 <strong class="text-primary">${module.title}</strong>
                                 <br><small class="text-muted">Table: ${module.table}</small>
                                 <br><small class="text-info">Fields: ${module.fields.join(', ')}</small>
                             </div>
                             <i class="bi bi-${getModuleIcon(module.table)} fs-3 text-muted"></i>
                         </div>
                     </label>
                 </div>
             `;

                moduleDiv.addEventListener('click', function(e) {
                    if (e.target.type !== 'checkbox') {
                        const checkbox = moduleDiv.querySelector('input[type="checkbox"]');
                        checkbox.checked = !checkbox.checked;
                    }
                    moduleDiv.classList.toggle('selected', moduleDiv.querySelector('input[type="checkbox"]').checked);
                });

                container.appendChild(moduleDiv);
            });

            document.querySelectorAll('.module-card input[type="checkbox"]').forEach(cb => {
                cb.closest('.module-card').classList.toggle('selected', cb.checked);
            });
        }

        function getModuleIcon(tableName) {
            const icons = {
                'categories': 'tags',
                'products': 'cart',
                'orders': 'receipt',
                'customers': 'people',
                'inventory': 'boxes',
                'reports': 'graph-up',
                'settings': 'gear',
                'blog': 'journal-text',
                'news': 'newspaper',
                'events': 'calendar-event',
                'users': 'people'
            };
            return icons[tableName] || 'table';
        }

        function startInstallation() {
            const installBtn = document.getElementById('installBtn');
            installBtn.disabled = true;
            installBtn.innerHTML = '<i class="spinner-border spinner-border-sm"></i> Installing...';

            updateProgress(10);
            logOutput('🚀 Starting installation process...');
            logOutput('📊 Selected modules: ' + selectedModules.join(', '));

            const installData = {
                action: 'install',
                dbConfig: dbConfig,
                modules: selectedModules
            };

            setTimeout(() => updateProgress(30), 500);
            setTimeout(() => logOutput('🗄️ Creating database tables...'), 800);
            setTimeout(() => updateProgress(50), 1200);
            setTimeout(() => logOutput('📄 Generating CRUD pages...'), 1500);
            setTimeout(() => updateProgress(70), 1800);
            setTimeout(() => logOutput('🧭 Building navigation menu...'), 2000);
            setTimeout(() => updateProgress(90), 2300);

            fetch(location.pathname, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(installData)
                })
                .then(response => response.json())
                .then(data => {
                    if (data.success) {
                        updateProgress(100);
                        logOutput('✅ Installation completed successfully!');
                        logOutput('🎉 Your CRUD system is ready to use!');

                        updateCreatedItemsList(selectedModules);

                        setTimeout(() => showStep(4), 1000);
                    } else {
                        logOutput('❌ Installation failed: ' + data.message);
                        installBtn.disabled = false;
                        installBtn.innerHTML = '<i class="bi bi-play-fill"></i> Retry Installation';
                        console.log(data.trace);
                    }
                })
                .catch(error => {
                    logOutput('❌ Installation error: ' + error.message);
                    installBtn.disabled = false;
                    installBtn.innerHTML = '<i class="bi bi-play-fill"></i> Retry Installation';
                });
        }

        function updateCreatedItemsList(modules) {
            const list = document.getElementById('createdItems');
            const additionalItems = modules.map(module =>
                `<li><strong>${module.charAt(0).toUpperCase() + module.slice(1)}</strong> management system</li>`
            ).join('');

            list.innerHTML = `
            <li>Database tables with proper relationships</li>
            <li>Auto-generated listing pages</li>
            <li>Complete CRUD operations</li>
            ${additionalItems}
        `;
        }

        function updateProgress(percent) {
            const progressBar = document.getElementById('progressBar');
            progressBar.style.width = percent + '%';
            progressBar.setAttribute('aria-valuenow', percent);
        }

        function logOutput(message) {
            const log = document.getElementById('logOutput');
            const timestamp = new Date().toLocaleTimeString();
            log.innerHTML += `<span style="color: #888">[${timestamp}]</span> ${message}<br>`;
            log.scrollTop = log.scrollHeight;
        }
    </script>
</body>

</html>

<?php
function testDatabaseConnection($config)
{
    try {
        $pdo = new PDO("mysql:host={$config['host']}", $config['username'], $config['password']);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$config['database']}` COLLATE 'utf8mb4_general_ci'");
        return array('success' => true, 'message' => 'Connection successful');
    } catch (PDOException $e) {
        return array('success' => false, 'message' => $e->getMessage(), 'trace' => $e->getTraceAsString());
    }
}

function scanCrudModules()
{
    $modules = array();
    $files = glob('pages/*_save.html');

    foreach ($files as $file) {
        $content = file_get_contents($file);
        $dom = new DOMDocument();
        @$dom->loadHTML($content);

        $forms = $dom->getElementsByTagName('form');
        foreach ($forms as $form) {
            $tableName = $form->getAttribute('data-table');
            if (!$tableName) continue;

            $fields = array();
            $inputs = $dom->getElementsByTagName('input');
            $textareas = $dom->getElementsByTagName('textarea');
            $selects = $dom->getElementsByTagName('select');

            foreach ($inputs as $input) {
                $name = $input->getAttribute('name');
                $type = $input->getAttribute('type');
                if ($name && !in_array($type, ['hidden', 'submit'])) {
                    $fields[] = $name;
                }
            }

            foreach ($textareas as $textarea) {
                $name = $textarea->getAttribute('name');
                if ($name) $fields[] = $name;
            }

            foreach ($selects as $select) {
                $name = $select->getAttribute('name');
                if ($name) $fields[] = $name;
            }

            $modules[] = array(
                'table' => $tableName,
                'title' => ucfirst($tableName),
                'fields' => $fields,
                'file' => $file
            );
        }
    }

    return array('success' => true, 'modules' => $modules);
}
function createTableFromSchema($pdo, $tableName, $schema, $tablePrefix)
{
    $baseTableName = str_replace($tablePrefix, '', $tableName);

    $tableExists = $pdo->query("SHOW TABLES LIKE '$tableName'")->rowCount() > 0;

    if (!$tableExists) {
        $sql = "CREATE TABLE `$tableName` (\n      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY";

        foreach ($schema as $fieldName => $config) {
            if (in_array($fieldName, ['_indexes', '_foreign_keys', '_triggers', '_events', '_views', '_functions', '_procedures', 'hide_listing'])) continue;

            $columnDef = $config['type'];

            if (!$config['nullable']) {
                $columnDef .= ' NOT NULL';
            } else {
                $columnDef .= ' NULL';
            }

            if (isset($config['default']) && $config['default'] !== 'NULL') {
                $columnDef .= " DEFAULT {$config['default']}";
            }

            $sql .= ",\n      `$fieldName` $columnDef";
        }

        $sql .= ",\n      created_by INT UNSIGNED DEFAULT 1";
        $sql .= ",\n      updated_by INT UNSIGNED DEFAULT 1";
        $sql .= ",\n      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP";
        $sql .= ",\n      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP";
        $sql .= ",\n      status ENUM('active','inactive','deleted') NOT NULL DEFAULT 'active'";

        foreach ($schema as $fieldName => $config) {
            if (in_array($fieldName, ['_indexes', '_foreign_keys', '_triggers', '_events', '_views', '_functions', '_procedures', 'hide_listing'])) continue;
            if (isset($config['unique']) && $config['unique']) {
                $sql .= ",\n      UNIQUE KEY `{$fieldName}_unique` (`$fieldName`)";
            }
        }

        $sql .= ",\n      INDEX `idx_{$baseTableName}_status` (`status`)";
        $sql .= ",\n      INDEX `idx_{$baseTableName}_created_at` (`created_at`)";

        if (isset($schema['_indexes'])) {
            foreach ($schema['_indexes'] as $indexName => $indexData) {
                if (isset($indexData['columns'])) {
                    $type = $indexData['type'] ?? 'INDEX';
                    $columns = $indexData['columns'];
                } else {
                    $type = 'INDEX';
                    $columns = $indexData;
                }

                $columnList = implode(', ', array_map(function ($col) {
                    return "`$col`";
                }, $columns));

                $sql .= ",\n      {$type} `$indexName` ($columnList)";
            }
        }

        if (isset($schema['_foreign_keys'])) {
            foreach ($schema['_foreign_keys'] as $fkName => $fk) {
                $column = $fk['column'];
                $references = $fk['references']; // e.g., "categories(id)"
                $sql .= ",\n      CONSTRAINT `$fkName` FOREIGN KEY (`$column`) REFERENCES $references";
            }
        }

        $sql .= "\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

        $pdo->exec($sql);
    } else {
        $existingColumns = [];
        $result = $pdo->query("SHOW COLUMNS FROM `$tableName`");
        while ($row = $result->fetch(PDO::FETCH_ASSOC)) {
            $existingColumns[] = $row['Field'];
        }

        $systemColumns = ['created_by', 'updated_by', 'created_at', 'updated_at', 'status'];

        foreach ($schema as $fieldName => $config) {
            if (in_array($fieldName, ['_indexes', '_foreign_keys', '_triggers', '_events', '_views', '_functions', '_procedures', 'hide_listing'])) continue;

            if (!in_array($fieldName, $existingColumns)) {
                $columnDef = $config['type'];
                if (!$config['nullable']) {
                    $columnDef .= ' NOT NULL';
                } else {
                    $columnDef .= ' NULL';
                }
                if (isset($config['default']) && $config['default'] !== 'NULL') {
                    $columnDef .= " DEFAULT {$config['default']}";
                }

                try {
                    $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `$fieldName` $columnDef");
                } catch (PDOException $e) {
                }
            }
        }

        foreach ($systemColumns as $sysCol) {
            if (!in_array($sysCol, $existingColumns)) {
                try {
                    switch ($sysCol) {
                        case 'created_by':
                            $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `created_by` INT UNSIGNED DEFAULT 1");
                            break;
                        case 'updated_by':
                            $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `updated_by` INT UNSIGNED DEFAULT 1");
                            break;
                        case 'created_at':
                            $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
                            break;
                        case 'updated_at':
                            $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP");
                            break;
                        case 'status':
                            $pdo->exec("ALTER TABLE `$tableName` ADD COLUMN `status` ENUM('active','inactive','deleted') NOT NULL DEFAULT 'active'");
                            break;
                    }
                } catch (PDOException $e) {
                }
            }
        }
    }

    if ($tableName === $tablePrefix . 'users') {
        $count = $pdo->query("SELECT COUNT(*) FROM `$tableName` WHERE status != 'deleted'")->fetchColumn();
        if ($count == 0) {
            $hashedPassword = password_hash('admin', PASSWORD_DEFAULT);
            $stmt = $pdo->prepare("INSERT INTO `$tableName` (fullname, email, username, password, role, status) VALUES (?, ?, ?, ?, ?, ?)");
            $stmt->execute(['Administrator', 'info@tanxe.com', 'admin', $hashedPassword, 'superadmin', 'active']);
        }
    }

    createDatabaseObjects($pdo, $tableName, $baseTableName, $schema);
}

function createDatabaseObjects($pdo, $tableName, $baseTableName, $schema)
{
    if (isset($schema['_triggers'])) {
        foreach ($schema['_triggers'] as $triggerName => $triggerConfig) {
            $fullTriggerName = "{$baseTableName}_trigger_{$triggerName}";
            try {
                $pdo->exec("DROP TRIGGER IF EXISTS `$fullTriggerName`");
                $triggerSql = str_replace('{TABLE}', $tableName, $triggerConfig['sql']);

                $sql = "
                    CREATE TRIGGER `$fullTriggerName`
                    {$triggerConfig['event']} ON `$tableName`
                    FOR EACH ROW
                    BEGIN\n\t$triggerSql\nEND";

                $pdo->exec($sql);
            } catch (PDOException $e) {
                error_log("Trigger creation failed: " . $e->getMessage());
            }
        }
    }

    if (isset($schema['_views'])) {
        foreach ($schema['_views'] as $viewName => $viewSql) {
            $fullViewName = "{$baseTableName}_view_{$viewName}";
            try {
                $pdo->exec("DROP VIEW IF EXISTS `$fullViewName`");
                $sql = str_replace('{TABLE}', $tableName, $viewSql);
                $pdo->exec("CREATE VIEW `$fullViewName` AS $sql");
            } catch (PDOException $e) {
                error_log("View creation failed: " . $e->getMessage());
            }
        }
    }

    if (isset($schema['_functions'])) {
        foreach ($schema['_functions'] as $functionName => $functionConfig) {
            $fullFunctionName = "{$baseTableName}_function_{$functionName}";
            try {
                $pdo->exec("DROP FUNCTION IF EXISTS `$fullFunctionName`");
                $functionSql = str_replace('{TABLE}', $tableName, $functionConfig['sql']);

                $sql = "
                    CREATE FUNCTION `$fullFunctionName`({$functionConfig['params']}) 
                    RETURNS {$functionConfig['returns']} 
                    READS SQL DATA 
                    DETERMINISTIC 
                    BEGIN\n\t$functionSql\nEND";

                $pdo->exec($sql);
            } catch (PDOException $e) {
                error_log("Function creation failed: " . $e->getMessage());
            }
        }
    }

    if (isset($schema['_procedures'])) {
        foreach ($schema['_procedures'] as $procedureName => $procedureConfig) {
            $fullProcedureName = "{$baseTableName}_procedure_{$procedureName}";
            try {
                $pdo->exec("DROP PROCEDURE IF EXISTS `$fullProcedureName`");
                $procedureSql = str_replace('{TABLE}', $tableName, $procedureConfig['sql']);

                $sql = "
                    CREATE PROCEDURE `$fullProcedureName`({$procedureConfig['params']}) 
                    BEGIN\n\t$procedureSql\nEND";

                $pdo->exec($sql);
            } catch (PDOException $e) {
                error_log("Procedure creation failed: " . $e->getMessage());
            }
        }
    }

    if (isset($schema['_events'])) {
        foreach ($schema['_events'] as $eventName => $eventConfig) {
            $fullEventName = "{$baseTableName}_event_{$eventName}";
            try {
                $pdo->exec("DROP EVENT IF EXISTS `$fullEventName`");
                $eventSql = str_replace('{TABLE}', $tableName, $eventConfig['sql']);
                $pdo->exec("CREATE EVENT `$fullEventName` ON SCHEDULE {$eventConfig['schedule']} DO $eventSql");
            } catch (PDOException $e) {
                error_log("Event creation failed: " . $e->getMessage());
            }
        }
    }
}
function buildSchemaFromForm($tableName, $fieldConfig)
{
    $schema = [];
    $customSchema = getCustomSchema($tableName);
    $systemColumns = ['id', 'created_by', 'updated_by', 'created_at', 'updated_at', 'status'];

    foreach ($fieldConfig as $fieldName => $config) {
        if (in_array($fieldName, $systemColumns)) continue;

        $fieldName = rtrim($fieldName, '[]');
        $schema[$fieldName] = [
            'type' => determineColumnType($config['type'], $fieldName, $config),
            'nullable' => !$config['required'],
            'default' => getDefaultValue($config['type'], $fieldName),
            'label' => $config['label'],
            'listable' => true
        ];

        if ($config['type'] === 'select' && $config['options']) {
            $schema[$fieldName]['options'] = $config['options'];
        }
    }

    foreach ($customSchema as $fieldName => $customConfig) {
        if (in_array($fieldName, ['_indexes', '_foreign_keys', '_triggers', '_events', '_views', '_functions', '_procedures', 'hide_listing'])) {
            $schema[$fieldName] = $customConfig;
            continue;
        }

        if (in_array($fieldName, $systemColumns)) continue;

        if (!isset($schema[$fieldName])) {
            $defaultConfig = [
                'type' => 'VARCHAR(255)',
                'nullable' => true,
                'default' => 'NULL',
                'label' => ucwords(str_replace('_', ' ', $fieldName)),
                'listable' => false
            ];
            $schema[$fieldName] = array_merge($defaultConfig, $customConfig);
        } else {
            $schema[$fieldName] = array_merge($schema[$fieldName], $customConfig);
        }
    }

    return $schema;
}
function performInstallation($data)
{
    try {
        $dbConfig = $data['dbConfig'];
        $modules = $data['modules'];

        $pdo = new PDO("mysql:host={$dbConfig['host']}", $dbConfig['username'], $dbConfig['password']);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbConfig['database']}` COLLATE 'utf8mb4_general_ci'");
        $pdo->exec("USE `{$dbConfig['database']}`");

        $pdo->exec("SET GLOBAL event_scheduler = ON");

        $crudModules = array();
        $files = glob('pages/*_save.html');
        usort($files, fn($a, $b) => $b === 'pages/users_save.html');

        $processedModules = array();

        foreach ($files as $file) {
            $content = file_get_contents($file);
            $dom = new DOMDocument();
            @$dom->loadHTML($content);

            $forms = $dom->getElementsByTagName('form');
            foreach ($forms as $form) {
                $tableName = $form->getAttribute('data-table');
                if (!$tableName || !in_array($tableName, $modules) || in_array($tableName, $processedModules)) continue;

                $fullTableName = $dbConfig['prefix'] . $tableName;
                $formFieldConfig = array();

                foreach ($dom->getElementsByTagName('input') as $input) {
                    $name = $input->getAttribute('name');
                    $type = $input->getAttribute('type');
                    if ($name && !in_array($type, ['hidden', 'submit'])) {
                        $formFieldConfig[$name] = getFieldConfig($input);
                    }
                }

                foreach ($dom->getElementsByTagName('textarea') as $textarea) {
                    $name = $textarea->getAttribute('name');
                    if ($name) {
                        $formFieldConfig[$name] = getFieldConfig($textarea);
                    }
                }

                foreach ($dom->getElementsByTagName('select') as $select) {
                    $name = $select->getAttribute('name');
                    if ($name) {
                        $formFieldConfig[$name] = getFieldConfig($select);
                    }
                }

                if (!empty($formFieldConfig)) {
                    $schema = buildSchemaFromForm($tableName, $formFieldConfig);

                    createTableFromSchema($pdo, $fullTableName, $schema, $dbConfig['prefix']);

                    $crudModules[$tableName] = array(
                        'fields' => $formFieldConfig,
                        'title' => ucfirst($tableName),
                        'icon' => getTableIcon($tableName),
                        'schema' => $schema
                    );

                    generateListingPage($tableName, $schema);
                    $processedModules[] = $tableName;
                }
            }
        }

        return array('success' => true, 'message' => 'Installation completed successfully');
    } catch (Exception $e) {
        return array('success' => false, 'message' => $e->getMessage(), 'trace' => $e->getTraceAsString());
    }
}

function getFieldConfig($element)
{
    $tagName = $element->tagName;
    $type = $element->getAttribute('type');
    if (empty($type)) $type = $tagName;

    return array(
        'type' => $type,
        'label' => getFieldLabel($element),
        'required' => $element->hasAttribute('required'),
        'options' => getSelectOptions($element)
    );
}

function getFieldLabel($element)
{
    $label = $element->getAttribute('data-label');
    if ($label) return $label;

    $name = $element->getAttribute('name');
    return ucwords(str_replace('_', ' ', $name));
}

function getSelectOptions($element)
{
    if ($element->tagName !== 'select') return null;

    $options = array();
    $optionElements = $element->getElementsByTagName('option');
    for ($i = 0; $i < $optionElements->length; $i++) {
        $option = $optionElements->item($i);
        $value = $option->getAttribute('value');
        $text = $option->textContent;
        if ($value) {
            $options[$value] = $text;
        }
    }
    return $options;
}

function determineColumnType($inputType, $fieldName, $config)
{
    switch ($inputType) {
        case 'email':
            return 'VARCHAR(320) COLLATE utf8mb4_unicode_ci';
        case 'text':
            if (strpos($fieldName, 'name') !== false || strpos($fieldName, 'title') !== false) {
                return 'VARCHAR(255) COLLATE utf8mb4_unicode_ci';
            }
            if (strpos($fieldName, 'slug') !== false) {
                return 'VARCHAR(255) COLLATE utf8mb4_unicode_ci';
            }
            return 'VARCHAR(255) COLLATE utf8mb4_unicode_ci';
        case 'password':
            return 'VARCHAR(255)';
        case 'number':
            if (strpos($fieldName, 'sell_price') !== false || strpos($fieldName, 'buy') !== false) {
                return 'DECIMAL(10,2)';
            }
            if (strpos($fieldName, 'weight') !== false) {
                return 'FLOAT UNSIGNED';
            }
            if (strpos($fieldName, 'quantity') !== false || strpos($fieldName, 'stock') !== false || strpos($fieldName, 'discount') !== false || strpos($fieldName, 'warranty_duration') !== false) {
                return 'INT UNSIGNED';
            }
            if (strpos($fieldName, '_id') !== false) {
                return 'INT';
            }
            return 'INT';
        case 'tel':
            return 'VARCHAR(20)';
        case 'checkbox':
            return 'BOOLEAN';
        case 'textarea':
            return 'TEXT COLLATE utf8mb4_unicode_ci';
        case 'select':
            if ($config['options'] && count($config['options']) <= 10) {
                $enumValues = array_keys($config['options']);
                return "ENUM('" . implode("','", $enumValues) . "')";
            }
            if (strpos($fieldName, '_id') !== false) {
                return 'INT';
            }
            return 'VARCHAR(100) COLLATE utf8mb4_unicode_ci';
        default:
            return 'VARCHAR(255) COLLATE utf8mb4_unicode_ci';
    }
}

function getDefaultValue($inputType, $fieldName)
{
    if (strpos($fieldName, 'sell_price') !== false || strpos($fieldName, 'buy') !== false) {
        return '0.0000';
    }
    if (strpos($fieldName, 'specifications') !== false || strpos($fieldName, 'images') !== false) {
        return 'NULL';
    }
    if ($inputType === 'number') {
        return '0';
    }
    if ($inputType === 'checkbox') {
        return 'FALSE';
    }
    return 'NULL';
}
function generateListingPage($tableName, $schema)
{
    $hideFields = $schema['hide_listing'] ?? [];
    $listableFields = array_filter($schema, function ($config, $fieldName) use ($hideFields) {
        return !in_array($fieldName, ['_indexes', '_foreign_keys', '_triggers', '_events', '_views', '_functions', '_procedures', 'hide_listing']) &&
            !in_array($fieldName, $hideFields);
    }, ARRAY_FILTER_USE_BOTH);

    $listableFields['created_at'] = [
        'type' => 'TIMESTAMP',
        'label' => 'Created At',
        'listable' => true
    ];
    $listableFields['updated_by'] = [
        'type' => 'INT UNSIGNED',
        'label' => 'Updated By',
        'listable' => true
    ];

    $columns = array();
    $nonEditableFields = [
        'id',
        'created_at',
        'updated_at',
        'created_by',
        'updated_by',
        'password',
        'verification_token',
        'reset_token',
        'locked_until',
        'last_login_at',
        'login_attempts',
        'images',
        'specifications'
    ];

    foreach ($listableFields as $field => $config) {
        $column = array(
            'field' => $field,
            'title' => $config['label'] ?? ucwords(str_replace('_', ' ', $field))
        );

        $isEditable = !in_array($field, $nonEditableFields);

        if (isset($config['type']) && (strpos($config['type'], 'JSON') !== false ||
            strpos($config['type'], 'TEXT') !== false)) {
            $isEditable = false;
        }

        if ($isEditable) {
            $column['editable'] = true;

            if (isset($config['options']) || strpos($config['type'] ?? '', 'ENUM') !== false) {
                $column['inputType'] = 'select';

                if (isset($config['options'])) {
                    $column['options'] = $config['options'];
                } elseif (strpos($config['type'], 'ENUM') !== false) {
                    preg_match('/ENUM\((.*?)\)/', $config['type'], $matches);
                    if (isset($matches[1])) {
                        $enumValues = array_map(function ($val) {
                            return trim($val, "'\"");
                        }, explode(',', $matches[1]));
                        $column['options'] = array_combine($enumValues, $enumValues);
                    }
                }
            } elseif (
                strpos($config['type'] ?? '', 'BOOLEAN') !== false ||
                $field === 'featured' || $field === 'email_verified'
            ) {
                $column['inputType'] = 'select';
                $column['options'] = array('0' => 'No', '1' => 'Yes');
            } elseif (
                strpos($config['type'] ?? '', 'INT') !== false ||
                strpos($config['type'] ?? '', 'DECIMAL') !== false ||
                strpos($config['type'] ?? '', 'FLOAT') !== false
            ) {
                $column['inputType'] = 'number';
            } else {
                $column['inputType'] = 'text';
            }
        }

        if (strpos($field, 'image') !== false || $field === 'images' || $field === 'photo' || $field === 'avatar') {
            $column['sortable'] = false;
            $column['width'] = 80;
            $column['render'] = '(value) => {
                if (!value) return "<div class=\"bg-light rounded d-flex align-items-center justify-content-center\" style=\"width:60px;height:60px;\"><i class=\"bi bi-image text-muted\"></i></div>";
                try {
                    const images = JSON.parse(value);
                    if (images && images.length > 0 && images[0].thumb) {
                        return `<img src="assets/${images[0].thumb}" class="rounded" style="width:60px;height:60px;object-fit:cover;">`;
                    }
                } catch(e) {}
                return "<div class=\"bg-light rounded d-flex align-items-center justify-content-center\" style=\"width:60px;height:60px;\"><i class=\"bi bi-image text-muted\"></i></div>";
            }';
        } elseif ($field === 'created_at' || $field === 'updated_at' || strpos($field, '_at') !== false) {
            $column['render'] = '(value) => {
                if (!value) return "Never";
                const date = new Date(value);
                const now = new Date();
                const diffInMs = now - date;
                const diffInMinutes = Math.floor(diffInMs / (1000 * 60));
                const diffInHours = Math.floor(diffInMinutes / 60);
                const diffInDays = Math.floor(diffInHours / 24);
                const diffInMonths = Math.floor(diffInDays / 30);
                
                if (diffInMinutes < 1) return "Just now";
                if (diffInMinutes < 60) return `${diffInMinutes} min${diffInMinutes > 1 ? "s" : ""} ago`;
                if (diffInHours < 24) return `${diffInHours} hour${diffInHours > 1 ? "s" : ""} ago`;
                if (diffInDays < 30) return `${diffInDays} day${diffInDays > 1 ? "s" : ""} ago`;
                return `${diffInMonths} month${diffInMonths > 1 ? "s" : ""} ago`;
            }';
        } elseif (isset($config['render'])) {
            $column['render'] = $config['render'];
        } elseif (isset($column['options'])) {
            $optionsJson = json_encode($column['options'], JSON_UNESCAPED_UNICODE);
            $column['render'] = "(value) => { const options = {$optionsJson}; return options[value] || value; }";
        } elseif ($field === 'status') {
            $column['render'] = '(value) => `<span class="badge bg-${value === "active" ? "success" : "secondary"}">${value}</span>`';
        }

        $columns[] = $column;
    }

    $columnsJson = json_encode($columns, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    $customActions = generateCustomActions($tableName);

    $htmlContent = "[pageHeader table='$tableName']";
    $jsContent = <<<JAVASCRIPT
<script type="module">
import { DataTable } from './datatable.js';
import { domCache } from './dom-cache.js';

const container = domCache.get('#{$tableName}-table');
if (container) {
window.dataTable = new DataTable(container, {
  table: '{$tableName}',
  columns: [
      {
          field: 'id',
          width: 80,
          title: '<input type="checkbox" class="select-all" data-table="{$tableName}"> ID',
          render: (value, row) => `<input type="checkbox" class="row-select" value="\${row.id}" data-table="{$tableName}"> <label>\${row.id}</label>`
      },
      ...{$columnsJson}
  ],
  actions: ['edit', 'delete']
});
}
</script>
JAVASCRIPT;

    $content = mb_convert_encoding($htmlContent . "\n\n" . $jsContent, 'UTF-8', 'auto');
    file_put_contents("pages/$tableName.html", $content);
}

function generateCustomActions($tableName)
{
    $actions = array();

    switch ($tableName) {
        case 'users':
            $actions = array(
                array(
                    'name' => 'activate',
                    'label' => 'Activate',
                    'icon' => 'bi-check-circle',
                    'class' => 'btn-success',
                    'condition' => 'row.status !== "active"'
                ),
                array(
                    'name' => 'deactivate',
                    'label' => 'Deactivate',
                    'icon' => 'bi-x-circle',
                    'class' => 'btn-warning',
                    'condition' => 'row.status === "active"'
                ),
                array(
                    'name' => 'verify-email',
                    'label' => 'Verify Email',
                    'icon' => 'bi-envelope-check',
                    'class' => 'btn-success',
                    'condition' => 'row.email_verified == 0'
                ),
                array(
                    'name' => 'reset-password',
                    'label' => 'Reset Password',
                    'icon' => 'bi-key',
                    'class' => 'btn-info'
                ),
                array(
                    'name' => 'login-as',
                    'label' => 'Login As',
                    'icon' => 'bi-person-check',
                    'class' => 'btn-secondary',
                    'condition' => 'row.role != "superadmin"'
                )
            );
            break;

        case 'products':
            $actions = array(
                array(
                    'name' => 'duplicate',
                    'label' => 'Duplicate',
                    'icon' => 'bi-files',
                    'class' => 'btn-info'
                ),
                array(
                    'name' => 'feature',
                    'label' => 'Feature',
                    'icon' => 'bi-star',
                    'class' => 'btn-success',
                    'condition' => 'row.display_location != "featured"'
                )
            );
            break;

        case 'categories':
            $actions = array(
                array(
                    'name' => 'add-subcategory',
                    'label' => 'Add Sub',
                    'icon' => 'bi-plus-square',
                    'class' => 'btn-info'
                )
            );
            break;

        default:
            $actions = array();
    }

    return json_encode($actions, JSON_PRETTY_PRINT);
}

function getTableIcon($tableName)
{
    $icons = array(
        'categories' => 'bi-tags',
        'products' => 'bi-cart',
        'orders' => 'bi-receipt',
        'customers' => 'bi-people',
        'inventory' => 'bi-boxes',
        'reports' => 'bi-graph-up',
        'settings' => 'bi-gear',
        'blog' => 'bi-journal-text',
        'news' => 'bi-newspaper',
        'events' => 'bi-calendar-event',
        'users' => 'bi-people'
    );

    return isset($icons[$tableName]) ? $icons[$tableName] : 'bi-table';
}
?>