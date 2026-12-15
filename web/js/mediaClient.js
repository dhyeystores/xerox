window.MediaClient = {
  friendlyHttpError(status, serverMsg) {
    const maxMb = (window.APP_CONFIG && window.APP_CONFIG.MAX_FILE_MB) || 4;
    if (status === 413) {
      return `File is over ${maxMb} MB limit. Please compress or split it, or share it with the shop directly.`;
    }
    if (status === 401 || status === 403) {
      return serverMsg || "Upload session expired. Please remove the file and try again.";
    }
    if (status === 429) {
      return "Too many uploads right now. Please wait a minute and try again.";
    }
    if (status >= 500) {
      return "Upload server is temporarily busy. Please try again in a moment.";
    }
    return serverMsg || `Upload could not be completed (error ${status}).`;
  },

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
        let data = null;
        try {
          data = JSON.parse(xhr.responseText || "{}");
        } catch {
          data = null;
        }

        if (xhr.status >= 200 && xhr.status < 300 && data && data.success && data.url) {
          resolve(data);
          return;
        }

        const serverMsg = (data && (data.error || data.detail)) || "";
        reject(new Error(this.friendlyHttpError(xhr.status, serverMsg)));
      };

      xhr.onerror = () =>
        reject(new Error("Could not reach the upload server. Check your internet connection."));
      xhr.ontimeout = () =>
        reject(new Error("Upload timed out on a slow connection. Please try again."));

      const form = new FormData();
      form.append("file", file, file.name);
      xhr.send(form);
    });
  },
};
