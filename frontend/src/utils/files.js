import API from "../api";

/**
 * Open a file that needs the sign-in token (certificates, label PDFs). A plain link can't send the
 * Authorization header, so fetch it as a blob and open that in a new tab.
 * `path` is an API path such as /calibration/files/12/download.
 */
export async function openProtectedFile(path, params) {
  // Open the tab first (inside the click) so the browser doesn't treat it as a blocked popup.
  const tab = window.open("", "_blank");
  try {
    const res = await API.get(path, { params, responseType: "blob" });
    const type = res.headers?.["content-type"] || res.data?.type || "application/octet-stream";
    const url = URL.createObjectURL(new Blob([res.data], { type }));
    if (tab) tab.location.href = url;
    else window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  } catch (err) {
    if (tab) tab.close();
    throw err;
  }
}

/** Error responses for blob requests arrive as a Blob; read the API's `detail` message out of it. */
export async function blobErrorMessage(err, fallback) {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      if (parsed?.detail) return typeof parsed.detail === "string" ? parsed.detail : fallback;
    } catch {
      /* not JSON */
    }
  }
  return err?.response?.data?.detail && typeof err.response.data.detail === "string" ? err.response.data.detail : fallback;
}
