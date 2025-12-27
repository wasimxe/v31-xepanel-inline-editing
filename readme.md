## 🚀 Setup

Set the `basePath` of the application in `index.html`:

```html
<base href="/XePanel/">
```

## 🎨 Update

You can add new theme in `script.js` and `style.css`

## 💡 Usage

Example of using **shortcode** in your HTML pages to trigger the `showToast` component from `components.js`:

```html
[showToast 
  message="Welcome to Users page!" 
  options="{ duration: 10000, title: 'Hello User', type: 'danger' }"
]
