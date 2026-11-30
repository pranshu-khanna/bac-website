import { useEffect, useState } from "react";
import api from "../../axios";
import SchoolsMap from "../Enrichment/SchoolsMap";
import LocationPickerMap from "./LocationPickerMap";
import BusyOverlay, { Spinner } from "./BusyOverlay";
import "../Enrichment/Enrichment.scss";

const KIND_LABELS = {
  school_campus: "School campus",
  camp_venue: "Camp venue",
  club_venue: "Club venue",
  office: "Office",
  online: "Online",
  other: "Other",
};

const EMPTY_FORM = {
  name: "",
  kind: "school_campus",
  address: "",
  city: "",
  lat: "",
  lng: "",
  geoQuery: "",
  isActive: true,
};

function toForm(location) {
  if (!location) return { ...EMPTY_FORM };
  return {
    name: location.name || "",
    kind: location.kind || "school_campus",
    address: location.address || "",
    city: location.city || "",
    lat: location.lat == null ? "" : String(location.lat),
    lng: location.lng == null ? "" : String(location.lng),
    geoQuery: location.geoQuery || "",
    isActive: location.isActive !== false,
  };
}

function LocationFields({ form, kinds, saving, onChange }) {
  return (
    <div className="enr-adm-location-fields">
      <label className="enr-adm-field">
        <span>Name</span>
        <input
          value={form.name}
          onChange={(e) => onChange("name", e.target.value)}
          disabled={saving}
          required
        />
      </label>

      <label className="enr-adm-field">
        <span>Type</span>
        <select
          value={form.kind}
          onChange={(e) => onChange("kind", e.target.value)}
          disabled={saving}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind] || kind}
            </option>
          ))}
        </select>
      </label>

      <label className="enr-adm-field">
        <span>Address</span>
        <input
          value={form.address}
          onChange={(e) => onChange("address", e.target.value)}
          disabled={saving}
        />
      </label>

      <label className="enr-adm-field">
        <span>City</span>
        <input
          value={form.city}
          onChange={(e) => onChange("city", e.target.value)}
          disabled={saving}
        />
      </label>

      <div className="enr-adm-field-row">
        <label className="enr-adm-field">
          <span>Location Lat</span>
          <input
            type="number"
            step="any"
            value={form.lat}
            onChange={(e) => onChange("lat", e.target.value)}
            disabled={saving}
          />
        </label>
        <label className="enr-adm-field">
          <span>Location Long</span>
          <input
            type="number"
            step="any"
            value={form.lng}
            onChange={(e) => onChange("lng", e.target.value)}
            disabled={saving}
          />
        </label>
      </div>

      <label className="enr-adm-check">
        <input
          type="checkbox"
          checked={form.isActive !== false}
          onChange={(e) => onChange("isActive", e.target.checked)}
          disabled={saving}
        />
        <span>Is Active</span>
      </label>
    </div>
  );
}

function LocationFormPage({ locationId = null, onCancel, onSaved }) {
  const isEdit = locationId != null;
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [kinds] = useState(Object.keys(KIND_LABELS).filter((k) => k !== "other"));
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [slug, setSlug] = useState("");

  useEffect(() => {
    if (!isEdit) {
      setForm({ ...EMPTY_FORM, kind: "school_campus", isActive: true });
      setLoading(false);
      setSlug("");
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get(`/enrichment/admin/locations/${locationId}`)
      .then((res) => {
        if (cancelled) return;
        setForm(toForm(res.data.location));
        setSlug(res.data.location?.slug || "");
      })
      .catch(() => {
        if (!cancelled) setError("Could not load location details.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isEdit, locationId]);

  const setField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const save = async () => {
    if (!String(form.name || "").trim()) {
      setError("Name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name,
      kind: form.kind,
      address: form.address,
      city: form.city,
      lat: form.lat === "" ? null : Number(form.lat),
      lng: form.lng === "" ? null : Number(form.lng),
      geoQuery: form.geoQuery,
      isActive: form.isActive !== false,
    };
    try {
      if (isEdit) {
        await api.put(`/enrichment/admin/locations/${locationId}`, payload);
      } else {
        await api.post("/enrichment/admin/locations", payload);
      }
      onSaved?.();
    } catch {
      setError("There was an error in Saving to the backend.");
    } finally {
      setSaving(false);
    }
  };

  const onMapPick = ({ lat: nextLat, lng: nextLng, address, city, name }) => {
    setForm((prev) => ({
      ...prev,
      lat: nextLat == null ? prev.lat : String(nextLat),
      lng: nextLng == null ? prev.lng : String(nextLng),
      address: address ? address : prev.address,
      city: city ? city : prev.city,
      name: prev.name.trim() ? prev.name : name || prev.name,
    }));
    setError(null);
  };

  return (
    <div className="enr-adm-locations">
      <BusyOverlay show={saving} label={isEdit ? "Updating location…" : "Saving location…"} />
      <div className="enr-adm-page-head">
        <div>
          <button type="button" className="enr-adm-crumb-link" onClick={onCancel}>
            ← Locations
          </button>
          <h1>{isEdit ? "Edit Location" : "Add Location"}</h1>
          <p>
            {isEdit ? (
              <>
                Update <code>enr_locations</code>
                {slug ? (
                  <>
                    {" "}
                    · <code>{slug}</code>
                  </>
                ) : null}
              </>
            ) : (
              <>
                Create a new row in <code>enr_locations</code>.
              </>
            )}
          </p>
        </div>
        <div className="enr-adm-page-actions">
          <button type="button" className="enr-adm-btn-primary" onClick={save} disabled={saving || loading}>
            {saving ? (
              <>
                <Spinner />
                {isEdit ? "Updating…" : "Saving…"}
              </>
            ) : isEdit ? (
              "Update location"
            ) : (
              "Save location"
            )}
          </button>
          <button type="button" className="enr-adm-btn-ghost" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
        </div>
      </div>

      <section className="enr-adm-form-card enr-adm-location-create">
        <header className="enr-adm-location-detail-head">
          <div>
            <h2>{isEdit ? "Edit location" : "New location"}</h2>
            <p className="enr-adm-form-hint">
              Search or click the map to fill latitude and longitude.
            </p>
          </div>
        </header>

        {loading ? <p className="enr-adm-loading">Loading location…</p> : null}
        {error ? <p className="enr-adm-error">{error}</p> : null}

        {!loading ? (
          <div className="enr-adm-location-create-layout">
            <LocationFields form={form} kinds={kinds} saving={saving} onChange={setField} />
            <LocationPickerMap lat={form.lat} lng={form.lng} onPick={onMapPick} />
          </div>
        ) : null}
      </section>
    </div>
  );
}

const LOCATION_KIND_TABS = [
  { id: "school_campus", label: "School campus" },
  { id: "camp_venue", label: "Camp venue" },
  { id: "club_venue", label: "Club venue" },
  { id: "office", label: "Office" },
];

export default function AdminEnrichmentLocations() {
  const [schools, setSchools] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mapKey, setMapKey] = useState(0);
  const [mode, setMode] = useState("map"); // map | form
  const [editId, setEditId] = useState(null);
  const [locationKind, setLocationKind] = useState("school_campus");

  const loadLocations = (kind = locationKind) => {
    setLoading(true);
    return api
      .get("/enrichment/admin/locations", { params: { kind } })
      .then((res) => {
        setSchools(res.data || null);
        setError(null);
      })
      .catch(() => {
        setError("Could not load locations.");
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/enrichment/admin/locations", { params: { kind: locationKind } })
      .then((res) => {
        if (cancelled) return;
        setSchools(res.data || null);
        setError(null);
        setMapKey((k) => k + 1);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load locations.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locationKind]);

  const openCreate = () => {
    setEditId(null);
    setMode("form");
  };

  const openEdit = (campus) => {
    setEditId(campus?.locationId ?? null);
    setMode("form");
  };

  const backToMap = async () => {
    await loadLocations(locationKind);
    setMapKey((k) => k + 1);
    setEditId(null);
    setMode("map");
  };

  if (mode === "form") {
    return (
      <LocationFormPage
        key={editId == null ? "create" : `edit-${editId}`}
        locationId={editId}
        onCancel={() => {
          setEditId(null);
          setMode("map");
        }}
        onSaved={backToMap}
      />
    );
  }

  return (
    <div className="enr-adm-locations">
      <div className="enr-adm-page-head">
        <div>
          <h1>Locations</h1>
          <p>Venues and campuses from <code>enr_locations</code>.</p>
        </div>
        <div className="enr-adm-page-actions">
          <button type="button" className="enr-adm-btn-primary" onClick={openCreate}>
            + Add Location
          </button>
        </div>
      </div>

      {loading && !schools ? <p className="enr-adm-loading">Loading locations…</p> : null}
      {error ? <p className="enr-adm-error">{error}</p> : null}

      {!error ? (
        <SchoolsMap
          key={`${mapKey}-${locationKind}`}
          schools={schools || { campuses: [] }}
          showDetail={false}
          mapHint="click Edit to update a location"
          onEditCampus={openEdit}
          kindTabs={LOCATION_KIND_TABS}
          selectedKind={locationKind}
          onKindChange={setLocationKind}
          searchPlaceholder="Search by name or city"
          countLabel="locations"
        />
      ) : null}
    </div>
  );
}
