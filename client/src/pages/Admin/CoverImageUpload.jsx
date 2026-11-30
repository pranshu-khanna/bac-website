import { useRef, useState } from "react";
import { uploadCoverImage } from "./enrichmentAdminApi";

const ACCEPT = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Cover image picker: drag & drop or browse. Uploads immediately and reports { key, url }.
 */
export default function CoverImageUpload({ imageUrl, onChange }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [dragOver, setDragOver] = useState(false);

  const handleFile = async (file) => {
    if (!file) return;
    if (!ACCEPT.includes(file.type)) {
      setError("Use a JPG, PNG, WebP or GIF image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Image must be 5 MB or smaller.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await uploadCoverImage(file);
      onChange({ key: saved.key, url: saved.url });
    } catch (err) {
      setError(err?.response?.data?.error || "Upload failed. Try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const pick = () => inputRef.current?.click();

  return (
    <div className="enr-adm-cover-upload">
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT.join(",")}
        hidden
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {imageUrl ? (
        <div className="enr-adm-cover-image">
          <img src={imageUrl} alt="Cover preview" />
          <div className="enr-adm-cover-actions">
            <button type="button" className="enr-adm-btn-ghost" onClick={pick} disabled={busy}>
              {busy ? "Uploading…" : "Replace"}
            </button>
            <button
              type="button"
              className="enr-adm-btn-ghost"
              onClick={() => onChange({ key: "", url: null })}
              disabled={busy}
            >
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`enr-adm-cover-drop enr-adm-cover-drop--active${dragOver ? " is-over" : ""}`}
          role="button"
          tabIndex={0}
          onClick={pick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pick();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
        >
          <strong>{busy ? "Uploading…" : "Drag & drop or browse"}</strong>
          <small>JPG, PNG, WebP or GIF · 1600×900 recommended · max 5 MB</small>
        </div>
      )}

      {error ? <p className="enr-adm-error enr-adm-cover-error">{error}</p> : null}
    </div>
  );
}
