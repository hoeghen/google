
/**
 * Google Auth Web Component
 * Standard JS Web Component for Google Login using Google Identity Services (GIS).
 */
class GoogleAuthComponent extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._clientId = '';
    this._scopes = 'openid profile email';
    this._user = null;
    this._token = null;
  }

  static get observedAttributes() {
    return ['client-id', 'scopes'];
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === 'client-id') this._clientId = newValue;
    if (name === 'scopes') this._scopes = newValue;

    // Re-initialize if the script is already loaded
    if (window.google?.accounts?.id) {
      this.initGis();
    }
    this.render();
  }

  connectedCallback() {
    this.restoreSession();
    this.render();
    this.loadGisScript();
  }

  restoreSession() {
    try {
      const savedUser = sessionStorage.getItem('google_auth_user');
      const savedToken = sessionStorage.getItem('google_auth_token');
      const savedScopes = sessionStorage.getItem('google_auth_scopes');

      if (savedUser) this._user = JSON.parse(savedUser);
      if (savedToken) this._accessToken = savedToken;
      if (savedScopes) this._grantedScopes = savedScopes;

      if (this._accessToken) {
        this.dispatchEvent(new CustomEvent('token-success', {
          detail: { accessToken: this._accessToken, scopes: this._grantedScopes },
          bubbles: true,
          composed: true
        }));
      } else if (this._user) {
        // If we have a user but no token (e.g. refresh), try to get one silently
        this.requestAccessToken();
      }
    } catch (e) {
      console.error('Failed to restore session', e);
    }
  }

  loadGisScript() {
    if (window.google?.accounts?.id) {
      this.initGis();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => this.initGis();
    document.head.appendChild(script);
  }

  initGis() {
    if (!this._clientId) {
      console.warn('GoogleAuthComponent: No client-id provided.');
      return;
    }

    // Initialize Identity Service (Sign In)
    google.accounts.id.initialize({
      client_id: this._clientId,
      callback: (response) => this.handleCredentialResponse(response),
      auto_select: false,
      itp_support: true,
    });

    // Initialize Token Client (Authorization/Scopes)
    this._tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: this._clientId,
      scope: this._scopes,
      callback: (response) => this.handleTokenResponse(response),
    });

    this.renderSignInButton();
  }

  handleCredentialResponse(response) {
    const payload = this.decodeJwt(response.credential);
    this._user = payload;
    this._idToken = response.credential;

    this.dispatchEvent(new CustomEvent('login-success', {
      detail: {
        user: this._user,
        token: this._idToken
      },
      bubbles: true,
      composed: true
    }));

    // AUTO-AUTH: Immediately request API access once identity is known
    this.requestAccessToken();

    this.render();
  }

  async handleTokenResponse(response) {
    if (response.error !== undefined) {
      console.error('Auth error:', response);
      return;
    }
    this._accessToken = response.access_token;
    this._grantedScopes = response.scope;

    // Fetch user info using the new access token
    try {
      const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { 'Authorization': `Bearer ${this._accessToken}` }
      });
      this._user = await userInfoResponse.json();
    } catch (e) {
      console.error('Failed to fetch user info', e);
    }

    // Persist session
    sessionStorage.setItem('google_auth_token', this._accessToken);
    sessionStorage.setItem('google_auth_scopes', this._grantedScopes);
    if (this._user) {
      sessionStorage.setItem('google_auth_user', JSON.stringify(this._user));
    }

    // Dispatch both events
    this.dispatchEvent(new CustomEvent('login-success', {
      detail: { user: this._user, token: this._accessToken },
      bubbles: true,
      composed: true
    }));

    this.dispatchEvent(new CustomEvent('token-success', {
      detail: { accessToken: this._accessToken, scopes: this._grantedScopes },
      bubbles: true,
      composed: true
    }));

    this.render();
  }

  requestAccessToken() {
    const options = { prompt: '' };

    // Add hint to skip account selection if we already know who the user is
    if (this._user && this._user.email) {
      options.hint = this._user.email;
    }

    this._tokenClient.requestAccessToken(options);
  }

  decodeJwt(token) {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      return JSON.parse(jsonPayload);
    } catch (e) {
      console.error('Failed to decode JWT', e);
      return null;
    }
  }

  logout() {
    this._user = null;
    this._idToken = null;
    this._accessToken = null;
    this._grantedScopes = null;

    sessionStorage.removeItem('google_auth_user');
    sessionStorage.removeItem('google_auth_token');
    sessionStorage.removeItem('google_auth_scopes');

    this.dispatchEvent(new CustomEvent('logout-success', {
      bubbles: true,
      composed: true
    }));

    this.render();
    this.renderSignInButton();
  }

  renderSignInButton() {
    const btnContainer = this.shadowRoot.getElementById('google-btn-container');
    if (btnContainer && !this._user) {
      btnContainer.innerHTML = `
        <button class="primary-btn" style="width: 100%; max-width: 300px; display: flex; align-items: center; justify-content: center; gap: 10px;">
          <svg width="20" height="20" viewBox="0 0 24 24">
            <path fill="currentColor" d="M21.35 11.1h-9.17v2.73h6.51c-.33 1.56-1.56 2.73-3.21 2.73-2.13 0-3.86-1.73-3.86-3.86 0-2.13 1.73-3.86 3.86-3.86 1.04 0 1.98.41 2.69 1.07l2.09-2.09c-1.21-1.14-2.81-1.84-4.78-1.84-3.97 0-7.19 3.22-7.19 7.19s3.22 7.19 7.19 7.19c3.04 0 5.63-2.25 6.13-5.21V11.1z"/>
          </svg>
          Connect Google Drive
        </button>
      `;
      btnContainer.querySelector('button').addEventListener('click', () => this.requestAccessToken());
    }
  }

  render() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: var(--wc-font-family, 'Outfit', sans-serif);
          color: var(--wc-text-color, #f8fafc);
        }
        .container {
          padding: 2.5rem;
          background: var(--wc-bg-color, rgba(15, 23, 42, 0.85));
          backdrop-filter: blur(20px);
          border-radius: var(--wc-radius-lg, 32px);
          border: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.08));
          box-shadow: 0 30px 60px -12px rgba(0, 0, 0, 0.6);
          max-width: 500px;
          margin: 0 auto;
          transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
        }
        .container:hover {
          transform: translateY(-8px);
          box-shadow: 0 40px 80px -12px rgba(59, 130, 246, 0.15);
        }
        .profile {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 1.5rem;
          animation: slideUp 0.6s ease-out;
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .avatar-container {
          position: relative;
        }
        .avatar {
          width: 110px;
          height: 110px;
          border-radius: 50%;
          border: 4px solid var(--wc-primary-color, #3b82f6);
          box-shadow: 0 0 30px rgba(59, 130, 246, 0.3);
          transition: all 0.3s ease;
        }
        .avatar:hover {
          transform: scale(1.05) rotate(5deg);
        }
        .info {
          text-align: center;
        }
        .name {
          font-size: 1.75rem;
          font-weight: 700;
          margin: 0;
          background: var(--wc-primary-gradient, linear-gradient(to right, #60a5fa, #a855f7, #ec4899));
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-size: 200% auto;
          animation: shine 3s linear infinite;
        }
        @keyframes shine {
          to { background-position: 200% center; }
        }
        .email {
          color: var(--wc-text-muted, #94a3b8);
          font-size: 1rem;
          margin-top: 0.25rem;
          letter-spacing: 0.02em;
        }
        .details-section {
          width: 100%;
          margin-top: 2rem;
        }
        .details-box {
          background: rgba(0, 0, 0, 0.3);
          padding: 1.2rem;
          border-radius: var(--wc-radius-md, 16px);
          font-family: var(--wc-mono-font-family, 'Fira Code', monospace);
          font-size: 0.75rem;
          overflow-x: auto;
          color: var(--wc-text-muted, #94a3b8);
          border: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.05));
          margin-top: 0.5rem;
        }
        .label {
          color: var(--wc-primary-color, #60a5fa);
          font-weight: 600;
          font-size: 0.85rem;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          display: block;
        }
        .actions {
          display: flex;
          gap: 1rem;
          margin-top: 2.5rem;
          width: 100%;
        }
        .primary-btn, .secondary-btn {
          flex: 1;
          padding: 0.8rem;
          border-radius: var(--wc-radius-md, 14px);
          cursor: pointer;
          font-weight: 600;
          transition: all 0.2s ease;
          border: none;
          font-size: 0.9rem;
        }
        .primary-btn {
          background: var(--wc-primary-btn-bg, linear-gradient(135deg, #3b82f6 0%, #2563eb 100%));
          color: var(--wc-primary-btn-text, white);
          box-shadow: 0 4px 15px rgba(37, 99, 235, 0.3);
        }
        .primary-btn:hover {
          transform: scale(1.02);
          box-shadow: 0 6px 20px rgba(37, 99, 235, 0.4);
        }
        .secondary-btn {
          background: var(--wc-secondary-btn-bg, rgba(255, 255, 255, 0.05));
          color: var(--wc-secondary-btn-text, white);
          border: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.1));
        }
        .secondary-btn:hover {
          background: rgba(255, 255, 255, 0.1);
        }
        .logout-btn {
          color: var(--wc-danger-color, #ef4444);
          background: transparent;
          border: none;
          margin-top: 1.5rem;
          cursor: pointer;
          font-size: 0.9rem;
          text-decoration: underline;
          opacity: 0.7;
        }
        .logout-btn:hover { opacity: 1; }
        #google-btn-container {
          display: flex;
          justify-content: center;
          margin: 2rem 0;
        }
        .scope-list {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-top: 0.5rem;
        }
        .scope-badge {
          background: rgba(139, 92, 246, 0.15);
          color: #a78bfa;
          padding: 4px 10px;
          border-radius: 8px;
          font-size: 0.7rem;
          border: 1px solid rgba(139, 92, 246, 0.2);
        }
        .status-pill {
          font-size: 0.65rem;
          padding: 2px 8px;
          border-radius: 12px;
          font-weight: 700;
          text-transform: uppercase;
          margin-bottom: 0.5rem;
          display: inline-block;
        }
        .status-pill.pending { background: rgba(245, 158, 11, 0.1); color: #f59e0b; }
        .status-pill.granted { background: rgba(16, 185, 129, 0.1); color: #10b981; }
      </style>
      <div class="container">
        ${!this._user ? `
          <div style="text-align: center;">
            <h2 style="margin-bottom: 0.5rem; font-size: 1.5rem;">Join the Future</h2>
            <p style="color: #94a3b8; font-size: 0.95rem;">Secure authentication powered by Google</p>
          </div>
          <div id="google-btn-container"></div>
          <p style="text-align: center; font-size: 0.8rem; color: #475569;">
            One-tap sign-in and premium security out of the box.
          </p>
        ` : `
          <div class="profile">
            <div class="avatar-container">
              <img src="${this._user.picture}" class="avatar" alt="Profile Picture">
            </div>
            <div class="info">
              <h3 class="name">${this._user.name}</h3>
              <div class="email">${this._user.email}</div>
            </div>

            <div class="details-section">
              <div class="status-pill ${this._grantedScopes ? 'granted' : 'pending'}">
                ${this._grantedScopes ? 'API Authorized' : 'Identity Only'}
              </div>
              <span class="label">${this._grantedScopes ? 'Granted Scopes' : 'Requested Scopes'}</span>
              <div class="scope-list">
                ${(this._grantedScopes || this._scopes).split(' ').map(s => `<span class="scope-badge">${s}</span>`).join('')}
              </div>

              <div style="margin-top: 1.5rem;">
                <span class="label">Identity Payload</span>
                <div class="details-box">
                  <pre>${JSON.stringify({
      sub: this._user.sub,
      verified: this._user.email_verified,
      locale: this._user.locale,
      exp: new Date(this._user.exp * 1000).toLocaleString()
    }, null, 2)}</pre>
                </div>
              </div>
            </div>

            ${!this._grantedScopes ? `
              <div style="text-align: center; color: #94a3b8; font-size: 0.9rem; margin-top: 1rem; animation: pulse 2s infinite;">
                <div class="status-pill pending">Connecting to API...</div>
                <p>Establishing secure connection to Drive</p>
              </div>
            ` : `
              <div class="actions">
                <button class="primary-btn" id="scope-btn">Update Scopes</button>
                <button class="secondary-btn" id="refresh-btn">Refresh Profile</button>
              </div>
            `}

            <button class="logout-btn" id="logout-btn">Sign Out</button>
          </div>
        `}
      </div>
    `;

    if (this._user) {
      const logoutBtn = this.shadowRoot.getElementById('logout-btn');
      const scopeBtn = this.shadowRoot.getElementById('scope-btn');
      const refreshBtn = this.shadowRoot.getElementById('refresh-btn');

      if (logoutBtn) logoutBtn.addEventListener('click', () => this.logout());
      if (scopeBtn) scopeBtn.addEventListener('click', () => this.requestAccessToken());
      if (refreshBtn) refreshBtn.addEventListener('click', () => this.render());
    } else {
      setTimeout(() => this.renderSignInButton(), 0);
    }
  }
}

customElements.define('google-auth', GoogleAuthComponent);
