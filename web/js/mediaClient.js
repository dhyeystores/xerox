window.MediaClient = {
  uploadFile(uploadUrl, ticket, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", uploadUrl, true);
      xhr.setRequestHeader("X-Upload-Ticket", ticket);

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && typeof onProgress === "function") {
          onProgress(Math.round((evt.loaded / evt.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status === 413) {
          const maxMb = (window.APP_CONFIG && window.APP_CONFIG.MAX_FILE_MB) || 4;
          reject(
            new Error(
              `File is over ${maxMb} MB limit. Please compress or split it, or share it with the shop directly.`
            )
          );
          return;
        }
        try {
          const data = JSON.parse(xhr.responseText || "{}");
          if (xhr.status >= 200 && xhr.status < 300 && data.success && data.url) {
            resolve(data);
          } else {
            reject(new Error(data.error || data.detail || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error(`Server error (${xhr.status}) while uploading file`));
        }
      };

      xhr.onerror = () => reject(new Error("Network error while uploading file"));
      xhr.ontimeout = () => reject(new Error("Upload timed out"));

      const form = new FormData();
      form.append("file", file, file.name);
      xhr.send(form);
    });
  },
};
