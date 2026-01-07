
/**
 * Google Folder Selector Web Component
 * Standard JS Web Component to browse and select folders in Google Drive.
 */
class GoogleFolderSelector extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._accessToken = null;
    this._currentFolderId = 'root';
    this._folders = [];
    this._loading = false;
    this._path = [{ id: 'root', name: 'My Drive' }];
    this._selectedFolder = null;
    this._error = null;
  }

  static get observedAttributes() {
    return ['access-token'];
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === 'access-token') {
      this._accessToken = newValue;
      if (this._accessToken) {
        this.fetchFolders(this._currentFolderId);
      } else {
        this._folders = [];
        this._error = null;
        this.render();
      }
    }
  }

  connectedCallback() {
    this.render();
    if (this._accessToken && this._folders.length === 0) {
      this.fetchFolders(this._currentFolderId);
    }
  }

  async fetchFolders(folderId) {
    if (!this._accessToken) {
      this._error = "Access token missing. Please log in.";
      this.render();
      return;
    }

    this._loading = true;
    this._error = null;
    this.render();

    try {
      const q = `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const response = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&orderBy=name`, {
        headers: {
          'Authorization': `Bearer ${this._accessToken}`
        }
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error?.message || 'Failed to fetch folders');
      }

      const data = await response.json();
      this._folders = data.files || [];
    } catch (error) {
      console.error('Error fetching folders:', error);
      this._error = error.message;
    } finally {
      this._loading = false;
      this.render();
    }
  }

  navigateInto(folderId, folderName) {
    this._currentFolderId = folderId;
    this._path.push({ id: folderId, name: folderName });
    this.fetchFolders(folderId);
  }

  navigateBack(index) {
    if (index === this._path.length - 1) return;
    this._path = this._path.slice(0, index + 1);
    this._currentFolderId = this._path[index].id;
    this.fetchFolders(this._currentFolderId);
  }

  handleSelect(folder) {
    this._selectedFolder = folder;
    this.dispatchEvent(new CustomEvent('folder-selected', {
      detail: folder,
      bubbles: true,
      composed: true
    }));
    this.render();
  }

  handleConfirm() {
    if (this._selectedFolder) {
      this.dispatchEvent(new CustomEvent('folder-confirmed', {
        detail: this._selectedFolder,
        bubbles: true,
        composed: true
      }));
    }
  }

  getFilteredFolders() {
    if (!this._searchQuery) return this._folders;
    return this._folders.filter(f => f.name.toLowerCase().includes(this._searchQuery.toLowerCase()));
  }

  render() {
    // Preserve scroll position
    const listEl = this.shadowRoot?.querySelector('.folder-list');
    const scrollPos = listEl ? listEl.scrollTop : 0;

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: var(--wc-font-family, 'Outfit', sans-serif);
          color: var(--wc-text-color, #f8fafc);
        }

        .container {
          background: var(--wc-bg-color, rgba(15, 23, 42, 0.85));
          backdrop-filter: blur(20px);
          border-radius: var(--wc-radius-lg, 24px);
          border: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.08));
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
          display: flex;
          flex-direction: column;
          height: 500px;
          overflow: hidden;
          transition: all 0.3s ease;
        }

        .header {
          padding: 1.5rem;
          background: rgba(255, 255, 255, 0.03);
          border-bottom: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.05));
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .title-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .title {
          font-size: 1.25rem;
          font-weight: 700;
          margin: 0;
          background: var(--wc-primary-gradient, linear-gradient(to right, #60a5fa, #a855f7));
          -webkit-background-clip: text;
          background-clip: text;
          -webkit-text-fill-color: transparent;
        }

        .search-container {
          position: relative;
          width: 100%;
        }

        .search-input {
          width: 100%;
          background: rgba(0, 0, 0, 0.2);
          border: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.1));
          border-radius: var(--wc-radius-md, 12px);
          padding: 0.6rem 1rem 0.6rem 2.5rem;
          color: var(--wc-text-color, white);
          font-family: inherit;
          font-size: 0.9rem;
          outline: none;
          transition: all 0.2s;
          box-sizing: border-box;
        }

        .search-input:focus {
          border-color: var(--wc-primary-color, #3b82f6);
          background: rgba(0, 0, 0, 0.4);
          box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
        }

        .search-icon {
          position: absolute;
          left: 0.8rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--wc-text-muted, #64748b);
          pointer-events: none;
        }

        .breadcrumbs {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          align-items: center;
          font-size: 0.9rem;
          color: var(--wc-text-muted, #94a3b8);
        }

        .breadcrumb-item {
          cursor: pointer;
          transition: color 0.2s;
        }

        .breadcrumb-item:hover {
          color: var(--wc-primary-color, #3b82f6);
        }

        .breadcrumb-separator {
          color: var(--wc-text-muted, #475569);
        }

        .folder-list {
          flex: 1;
          overflow-y: auto;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .folder-item {
          display: flex;
          align-items: center;
          padding: 0.75rem 1rem;
          border-radius: var(--wc-radius-md, 12px);
          cursor: pointer;
          transition: all 0.2s;
          background: rgba(255, 255, 255, 0.02);
          border: 1px solid transparent;
        }

        .folder-item:hover {
          background: rgba(59, 130, 246, 0.1);
          border-color: rgba(59, 130, 246, 0.2);
        }

        .folder-item.selected {
          background: rgba(59, 130, 246, 0.2);
          border-color: var(--wc-primary-color, #3b82f6);
        }

        .folder-icon {
          width: 24px;
          height: 24px;
          margin-right: 1rem;
          color: var(--wc-folder-icon-color, #fbbf24);
        }

        .folder-name {
          flex: 1;
          font-weight: 500;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .folder-actions {
          display: flex;
          gap: 0.5rem;
        }

        .btn-circle {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: rgba(255, 255, 255, 0.05);
          color: white;
          cursor: pointer;
          transition: background 0.2s;
        }

        .btn-circle:hover {
          background: rgba(255, 255, 255, 0.15);
        }

        .footer {
          padding: 1.25rem;
          background: rgba(0, 0, 0, 0.2);
          display: flex;
          justify-content: flex-end;
          align-items: center;
          gap: 1rem;
          border-top: 1px solid var(--wc-border-color, rgba(255, 255, 255, 0.05));
        }

        .selection-info {
          flex: 1;
          font-size: 0.85rem;
          color: var(--wc-text-muted, #94a3b8);
        }

        .selection-info span {
          color: var(--wc-primary-color, #3b82f6);
          font-weight: 600;
        }

        .primary-btn {
          padding: 0.6rem 1.5rem;
          border-radius: var(--wc-radius-md, 10px);
          background: var(--wc-primary-btn-bg, linear-gradient(135deg, #3b82f6 0%, #2563eb 100%));
          color: var(--wc-primary-btn-text, white);
          border: none;
          font-weight: 600;
          cursor: pointer;
          transition: transform 0.2s, box-shadow 0.2s;
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.3);
        }

        .primary-btn:hover:not(:disabled) {
          transform: translateY(-2px);
          box-shadow: 0 6px 15px rgba(37, 99, 235, 0.4);
        }

        .primary-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          filter: grayscale(1);
        }

        /* Loading Animation */
        .shimmer {
          height: 48px;
          background: linear-gradient(90deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.03) 100%);
          background-size: 200% 100%;
          animation: shimmer 1.5s infinite linear;
          border-radius: var(--wc-radius-md, 12px);
          margin-bottom: 0.5rem;
        }

        @keyframes shimmer {
          to { background-position: -200% 0; }
        }

        .empty-state, .error-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 100%;
          color: var(--wc-text-muted, #64748b);
          text-align: center;
          padding: 2rem;
        }

        .error-state {
          color: var(--wc-danger-color, #ef4444);
        }

        /* Scrollbar styling */
        .folder-list::-webkit-scrollbar {
          width: 6px;
        }
        .folder-list::-webkit-scrollbar-track {
          background: transparent;
        }
        .folder-list::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 10px;
        }
        .folder-list::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      </style>

      <div class="container">
        <div class="header">
          <div class="title-row">
            <h2 class="title">Select Folder</h2>
            <div class="breadcrumbs">
              ${this._path.map((p, i) => `
                <span class="breadcrumb-item" data-index="${i}">${p.name}</span>
                ${i < this._path.length - 1 ? '<span class="breadcrumb-separator">/</span>' : ''}
              `).join('')}
            </div>
          </div>
          <div class="search-container">
            <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input type="text" class="search-input" id="search-input" placeholder="Search folders in here..." value="${this._searchQuery || ''}">
          </div>
        </div>

        <div class="folder-list">
          ${this._loading ? Array(5).fill(0).map(() => `<div class="shimmer"></div>`).join('') : ''}
          
          ${!this._loading && this._error ? `
            <div class="error-state">
              <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" viewBox="0 0 24 24" style="margin-bottom: 1rem;">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
              </svg>
              <p>${this._error}</p>
            </div>
          ` : ''}

          ${!this._loading && !this._error && this.getFilteredFolders().length === 0 ? `
            <div class="empty-state">
              <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" fill="currentColor" viewBox="0 0 24 24" style="margin-bottom: 1rem; opacity: 0.5;">
                <path d="M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-2 10H6v-2h12v2zm0-4H6V10h12v2z"/>
              </svg>
              <p>${this._searchQuery ? 'No folders match your search.' : 'No subfolders found here.'}</p>
            </div>
          ` : ''}

          ${!this._loading && !this._error && this.getFilteredFolders().length > 0 ? this.getFilteredFolders().map(folder => `
            <div class="folder-item ${this._selectedFolder?.id === folder.id ? 'selected' : ''}" data-id="${folder.id}" data-name="${folder.name}">
              <svg class="folder-icon" fill="currentColor" viewBox="0 0 24 24">
                <path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
              </svg>
              <span class="folder-name">${folder.name}</span>
              <div class="folder-actions">
                <button class="btn-circle navigate-btn" title="Open folder">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 18l6-6-6-6"/>
                  </svg>
                </button>
              </div>
            </div>
          `).join('') : ''}
        </div>

        <div class="footer">
          <div class="selection-info">
            ${this._selectedFolder ? `Selected: <span>${this._selectedFolder.name}</span>` : 'Click a folder to select'}
          </div>
          <button class="primary-btn" id="confirm-btn" ${!this._selectedFolder ? 'disabled' : ''}>
            Select Folder
          </button>
        </div>
      </div>
    `;

    // Event Listeners
    this.shadowRoot.querySelectorAll('.breadcrumb-item').forEach(item => {
      item.addEventListener('click', () => {
        const index = parseInt(item.getAttribute('data-index'));
        this.navigateBack(index);
      });
    });

    this.shadowRoot.querySelectorAll('.folder-item').forEach(item => {
      item.addEventListener('click', (e) => {
        // Prevent selection if clicking navigate button
        if (e.target.closest('.navigate-btn')) return;

        const id = item.getAttribute('data-id');
        const name = item.getAttribute('data-name');
        this.handleSelect({ id, name });
      });

      // Add double click to navigate
      item.addEventListener('dblclick', (e) => {
        if (e.target.closest('.navigate-btn')) return;

        const id = item.getAttribute('data-id');
        const name = item.getAttribute('data-name');
        this.navigateInto(id, name);
      });
    });

    this.shadowRoot.querySelectorAll('.navigate-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = btn.closest('.folder-item');
        const id = item.getAttribute('data-id');
        const name = item.getAttribute('data-name');
        this.navigateInto(id, name);
      });
    });

    const confirmBtn = this.shadowRoot.getElementById('confirm-btn');
    if (confirmBtn) {
      confirmBtn.addEventListener('click', () => this.handleConfirm());
    }

    const searchInput = this.shadowRoot.getElementById('search-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        this._searchQuery = e.target.value;
        this.render();
        // Maintain focus and cursor position
        const input = this.shadowRoot.getElementById('search-input');
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
      });
    }

    // Restore scroll position
    const newListEl = this.shadowRoot.querySelector('.folder-list');
    if (newListEl) {
      newListEl.scrollTop = scrollPos;
    }
  }
}

customElements.define('google-folder-selector', GoogleFolderSelector);
