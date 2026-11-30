import { useEffect, useMemo, useState } from "react";
import api from "../../axios";
import { enrichmentLogger } from "./enrichmentLogger";
import BusyOverlay, { Spinner } from "./BusyOverlay";
import AdminUserRoles from "./AdminUserRoles";

const PAGE_SIZE = 20;

const SETTINGS_TABS = [
  { id: "logging", label: "Logging" },
  { id: "user_roles", label: "User Roles" },
  { id: "asset_store", label: "Asset Store" },
];

function LoggingSettings() {
  const [buttons, setButtons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [visible, setVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/enrichment/admin/logging/buttons")
      .then((res) => {
        if (!cancelled) {
          setButtons(res.data.buttons || []);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load logging settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = useMemo(() => buttons.slice(0, visible), [buttons, visible]);
  const hasMore = visible < buttons.length;

  const toggle = (buttonKey, field) => {
    setButtons((rows) =>
      rows.map((r) => (r.buttonKey === buttonKey ? { ...r, [field]: !r[field] } : r)),
    );
    setMessage(null);
  };

  const saveLogging = async () => {
    setSaving(true);
    setMessage(null);
    try {
      enrichmentLogger.track("logging_config_save", { count: buttons.length });
      const { data } = await api.put("/enrichment/admin/logging/buttons", { buttons });
      setButtons(data.buttons || buttons);
      setMessage("Logging settings saved.");
    } catch {
      setError("Could not save logging settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="enr-adm-form-card enr-adm-logging">
      <BusyOverlay show={saving} label="Saving logging settings…" />
      <header className="enr-adm-logging-head">
        <div>
          <h2>Logging</h2>
          <p className="enr-adm-form-hint">
            Choose which button presses write an audit event. Column payloads are stubbed for now
            and will be configured later.
          </p>
        </div>
        <button
          type="button"
          className="enr-adm-btn-primary"
          onClick={saveLogging}
          disabled={saving || loading}
        >
          {saving ? (
            <>
              <Spinner />
              Saving…
            </>
          ) : (
            "Save logging"
          )}
        </button>
      </header>

      {loading ? <p className="enr-adm-loading">Loading logging config…</p> : null}
      {error ? <p className="enr-adm-error">{error}</p> : null}
      {message ? <p className="enr-adm-toast">{message}</p> : null}

      {!loading && !error ? (
        <>
          <div className="enr-adm-logging-table-wrap">
            <table className="enr-adm-logging-table">
              <thead>
                <tr>
                  <th>Button Name</th>
                  <th>Path</th>
                  <th>Log to DB</th>
                  <th>Log to S3</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.buttonKey}>
                    <td>
                      <strong>{row.buttonName}</strong>
                      <small>{row.buttonKey}</small>
                    </td>
                    <td>
                      <code className="enr-adm-logging-path">{row.path || "—"}</code>
                    </td>
                    <td>
                      <label className="enr-adm-logging-check">
                        <input
                          type="checkbox"
                          checked={Boolean(row.logToDb)}
                          onChange={() => toggle(row.buttonKey, "logToDb")}
                        />
                        <span className="enr-adm-sr-only">Log to DB</span>
                      </label>
                    </td>
                    <td>
                      <label className="enr-adm-logging-check">
                        <input
                          type="checkbox"
                          checked={Boolean(row.logToS3)}
                          onChange={() => toggle(row.buttonKey, "logToS3")}
                        />
                        <span className="enr-adm-sr-only">Log to S3</span>
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="enr-adm-logging-foot">
            <span>
              Showing {shown.length} of {buttons.length}
            </span>
            {hasMore ? (
              <button
                type="button"
                className="enr-adm-btn-ghost"
                onClick={() => setVisible((n) => n + PAGE_SIZE)}
              >
                Show more
              </button>
            ) : buttons.length > PAGE_SIZE ? (
              <button
                type="button"
                className="enr-adm-btn-ghost"
                onClick={() => setVisible(PAGE_SIZE)}
              >
                Show less
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  );
}

function UserRolesSettings() {
  return (
    <section className="enr-adm-form-card enr-adm-settings-panel">
      <header className="enr-adm-logging-head">
        <div>
          <h2>User Roles</h2>
          <p className="enr-adm-form-hint">
            Manage who can access enrichment admin.
          </p>
        </div>
      </header>
      <AdminUserRoles />
    </section>
  );
}

function AssetStoreSettings() {
  const [bucketRoot, setBucketRoot] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/enrichment/admin/settings/asset-store")
      .then((res) => {
        if (!cancelled) {
          setBucketRoot(res.data.bucketRoot || "");
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Could not load asset store settings.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveAssetStore = async () => {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      enrichmentLogger.track("asset_store_save", { bucketRoot });
      const { data } = await api.put("/enrichment/admin/settings/asset-store", { bucketRoot });
      setBucketRoot(data.bucketRoot || bucketRoot);
      setMessage("Asset store setting saved.");
    } catch (err) {
      setError(err?.response?.data?.error || "Could not save asset store settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="enr-adm-form-card enr-adm-settings-panel">
      <BusyOverlay show={saving} label="Saving asset store…" />
      <header className="enr-adm-logging-head">
        <div>
          <h2>Asset Store</h2>
          <p className="enr-adm-form-hint">
            Where school photos, cover images and instructor photos are stored. Use{" "}
            <code>s3://bucket-name</code> for a private S3 bucket (the API reads and writes it with its
            AWS credentials), or a filesystem path such as the repo <code>s3_bucket</code> folder for
            local development.
          </p>
        </div>
        <button
          type="button"
          className="enr-adm-btn-primary"
          onClick={saveAssetStore}
          disabled={saving || loading}
        >
          {saving ? (
            <>
              <Spinner />
              Saving…
            </>
          ) : (
            "Save asset store"
          )}
        </button>
      </header>

      {loading ? <p className="enr-adm-loading">Loading asset store…</p> : null}
      {error ? <p className="enr-adm-error">{error}</p> : null}
      {message ? <p className="enr-adm-toast">{message}</p> : null}

      {!loading ? (
        <label className="enr-adm-field enr-adm-asset-store-field">
          <span className="enr-adm-label">Bucket root</span>
          <input
            type="text"
            className="enr-adm-input"
            value={bucketRoot}
            onChange={(e) => {
              setBucketRoot(e.target.value);
              setMessage(null);
            }}
            placeholder="s3://bucket-name or /path/to/s3_bucket"
            spellCheck={false}
            autoComplete="off"
          />
          <span className="enr-adm-form-hint">
            Stored as <code>asset_store_bucket_root</code> in <code>enr_admin_setting</code>.
          </span>
        </label>
      ) : null}
    </section>
  );
}

export default function AdminEnrichmentSettings() {
  const [tab, setTab] = useState(SETTINGS_TABS[0].id);

  return (
    <div className="enr-adm-settings">
      <div className="enr-adm-page-head">
        <div>
          <h1>Settings</h1>
          <p>Site-wide enrichment admin preferences.</p>
        </div>
      </div>

      <div className="enr-adm-type-tabs" role="tablist" aria-label="Settings section">
        {SETTINGS_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`enr-adm-type-tab${tab === item.id ? " is-active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "logging" ? <LoggingSettings /> : null}
      {tab === "user_roles" ? <UserRolesSettings /> : null}
      {tab === "asset_store" ? <AssetStoreSettings /> : null}
    </div>
  );
}
