/**
 * GoogleDriveService
 * A pure service for interacting with the Google Drive API.
 */
class GoogleDriveService {
    constructor(accessToken) {
        this.accessToken = accessToken;
    }

    /**
     * Recursively fetches all files within a folder and its subfolders.
     * @param {string} folderId - The ID of the starting folder.
     * @param {function} onProgress - Optional callback for tracking progress (receives current file count).
     * @returns {Promise<Array>} - A flat list of file objects with name and date.
     */
    async getRecursiveFiles(folderId, onProgress = null) {
        if (!this.accessToken) throw new Error('Access token is required');

        const files = [];
        const queue = [folderId];
        const visited = new Set();

        while (queue.length > 0) {
            const currentFolderId = queue.shift();
            if (visited.has(currentFolderId)) continue;
            visited.add(currentFolderId);

            let pageToken = null;
            do {
                const query = `'${currentFolderId}' in parents and trashed = false`;
                const url = new URL('https://www.googleapis.com/drive/v3/files');
                url.searchParams.append('q', query);
                url.searchParams.append('fields', 'nextPageToken, files(id, name, mimeType, createdTime, size)');
                url.searchParams.append('pageSize', '100');
                if (pageToken) url.searchParams.append('pageToken', pageToken);

                const response = await fetch(url, {
                    headers: { 'Authorization': `Bearer ${this.accessToken}` }
                });

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(`Google API Error: ${errorData.error.message || response.statusText}`);
                }

                const data = await response.json();

                for (const file of data.files) {
                    if (file.mimeType === 'application/vnd.google-apps.folder') {
                        queue.push(file.id);
                    } else {
                        // Standardize format
                        files.push({
                            id: file.id,
                            name: file.name,
                            mimeType: file.mimeType,
                            createdTime: file.createdTime,
                            size: file.size
                        });
                    }
                }

                pageToken = data.nextPageToken;
                if (onProgress) onProgress(files.length);
            } while (pageToken);
        }

        // Return sorted result
        return files.sort((a, b) => a.name.localeCompare(b.name));
    }

    async downloadFile(fileId) {
        const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
            headers: { 'Authorization': `Bearer ${this.accessToken}` }
        });
        if (!response.ok) throw new Error(`Failed to download file: ${response.statusText}`);
        return await response.blob();
    }
}

// Export for global use in browser
window.GoogleDriveService = GoogleDriveService;
