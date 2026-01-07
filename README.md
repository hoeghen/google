# 🚀 Google Auth Web Component

A premium, drop-in Web Component for Google Identity Services (GIS). It provides seamless authentication (ID Tokens) and authorization (Access Tokens) with a modern, glassmorphic UI.

## ✨ Features
- **Modern UI**: Glassmorphism, smooth animations, and responsive design.
- **Auto-Decoding**: Automatically decodes the Google JWT/ID Token to show user profile details.
- **Authorization Support**: Easily request additional OAuth2 scopes via the built-in "Request Extra Scopes" button.
- **Zero Dependencies**: Built with standard JavaScript Web Components and vanilla CSS.

## 📦 Installation

Simply include the script in your HTML:

```html
<script src="google-auth-component.js"></script>
```

### 1. Google Auth Component
Place the `<google-auth>` tag for authentication.

```html
<google-auth 
    client-id="YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com"
    scopes="openid profile email">
</google-auth>
```

### 2. Google Folder Selector
Place the `<google-folder-selector>` tag to browse and select folders. It requires an `access-token` provided by the auth component.

```html
<google-folder-selector 
    access-token="YA29.A0AfH6SMC...">
</google-folder-selector>
```

### Attributes
| Attribute | Description | Default |
|-----------|-------------|---------|
| `client-id` | Your Google OAuth 2.0 Client ID (Required) | `""` |
| `scopes` | Space-separated list of OAuth scopes | `openid profile email` |

### Events (Auth)
The auth component emits custom events:

```javascript
const auth = document.querySelector('google-auth');

// Triggered after successful login
auth.addEventListener('login-success', (e) => {
    console.log('User Profile:', e.detail.user);
});

// Triggered after requesting extra scopes (Access Token)
auth.addEventListener('token-success', (e) => {
    console.log('Access Token:', e.detail.accessToken);
});
```

### Events (Folder Selector)
The folder selector component emits:

```javascript
const selector = document.querySelector('google-folder-selector');

// Triggered when a folder is clicked in the list
selector.addEventListener('folder-selected', (e) => {
    console.log('Clicked Folder:', e.detail.name, e.detail.id);
});

// Triggered when the "Select Folder" button is clicked
selector.addEventListener('folder-confirmed', (e) => {
    console.log('Confirmed Selection:', e.detail.id);
});
```

## ⚙️ Google Cloud Console Setup

To use this component, you must configure a project in the [Google Cloud Console](https://console.cloud.google.com/):

1.  **Create/Select a Project**.
2.  **Configure OAuth Consent Screen**:
    *   Set it to "External" or "Internal".
    *   Add the necessary scopes (email, profile, openid).
3.  **Create Credentials**:
    *   Click "Create Credentials" > "OAuth client ID".
    *   Select **Web application**.
    *   Under **Authorized JavaScript origins**, add:
        *   `http://localhost`
        *   `http://localhost:5173` (or your specific dev port)
4.  **Copy the Client ID** and paste it into the component attribute.

## 🧪 Testing

1. Ensure you have `npm` installed.
2. Run the development server:
   ```bash
   npm run dev
   ```
3. Open `http://localhost:5000/tests/test-google-drive.html` to see both components working together.

---
*Created with ❤️ by Antigravity*
