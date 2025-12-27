// lang.js
import { domCache } from './dom-cache.js';

const dictionary = {
    'dashboard': ['Dashboard', 'ڈیش بورڈ', 'لوحة القيادة', 'Tableau de bord', 'Tablero', 'Ταμπλό', 'Панель управления'],
    'users': ['Users', 'صارفین', 'المستخدمون', 'Utilisateurs', 'Usuarios', 'Χρήστες', 'Пользователи'],
    'products': ['Products', 'مصنوعات', 'المنتجات', 'Produits', 'Productos', 'Προϊόντα', 'Продукты'],
    'search': ['Search', 'تلاش', 'بحث', 'Rechercher', 'Buscar', 'Αναζήτηση', 'Поиск'],
    'settings': ['Settings', 'ترتیبات', 'الإعدادات', 'Paramètres', 'Configuración', 'Ρυθμίσεις', 'Настройки'],
    'profile': ['Profile', 'پروفائل', 'الملف الشخصي', 'Profil', 'Perfil', 'Προφίλ', 'Профиль'],
    'log out': ['Log out', 'لاگ آوٹ', 'تسجيل خروج', 'Déconnexion', 'Cerrar sesión', 'Αποσύνδεση', 'Выйти'],
    'theme settings': ['Theme Settings', 'تھیم ترتیبات', 'إعدادات المظهر', 'Paramètres du thème', 'Configuración del tema', 'Ρυθμίσεις θέματος', 'Настройки темы'],
    'choose theme': ['Choose Theme', 'تھیم منتخب کریں', 'اختر المظهر', 'Choisir le thème', 'Elegir tema', 'Επιλέξτε θέμα', 'Выбрать тему'],
    'language': ['Language', 'زبان', 'اللغة', 'Langue', 'Idioma', 'Γλώσσα', 'Язык']
};

const originalTexts = new WeakMap();

export function lang(text) {
    if (!text.trim().length) return text;
    const languageIndex = ['english', 'urdu', 'arabic', 'french', 'spanish', 'greek', 'russian'].indexOf(localStorage.getItem('language') || window.config.defaultLanguage);
    return (dictionary[text.toLowerCase()] && dictionary[text.toLowerCase()][languageIndex]) || text;
}

export function setRTL() {
    const language = localStorage.getItem('language') || window.config.defaultLanguage;
    const isRTL = ['arabic', 'urdu'].includes(language);
    document.body[isRTL ? 'setAttribute' : 'removeAttribute']('dir', 'rtl');
    document.body.classList.toggle('urdu-font', language === 'urdu');

    const bootstrapLink = domCache.getAll('link[href*="bootstrap"]').find(link => link.href.includes('bootstrap.min.css') || link.href.includes('bootstrap.rtl.min.css'));
    if (bootstrapLink) {
        bootstrapLink.href = isRTL ? 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.rtl.min.css' : 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css';
    }
    domCache.invalidateOnStyleChange();
}

export function tryTranslateWholePage() {
    domCache.getAll('*:not(script):not(style):not(noscript):not(meta):not(link)').forEach(element => {
        const placeholderText = element.getAttribute('placeholder');
        if (placeholderText && placeholderText.length) {
            if (!element.hasAttribute('data-original-placeholder')) element.setAttribute('data-original-placeholder', placeholderText);
            element.setAttribute('placeholder', lang(element.getAttribute('data-original-placeholder')));
        }

        element.childNodes.forEach(node => {
            if (node.nodeType === Node.TEXT_NODE) {
                let text = node.textContent.trim();
                if (text.length) {
                    if (!originalTexts.has(node)) originalTexts.set(node, text);
                    node.textContent = lang(originalTexts.get(node));
                }
            }
        });
    });
}

export function initLanguageHandling() {
    const languageSelect = domCache.get('#languageSelect');
    if (languageSelect) languageSelect.value = localStorage.getItem('language') || window.config.defaultLanguage;
    setRTL();
    tryTranslateWholePage();
}