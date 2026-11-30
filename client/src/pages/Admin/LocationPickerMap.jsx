import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const DEFAULT_CENTER = { lat: 37.45, lng: -122.05 };
const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

let googleMapsPromise = null;

function loadGoogleMaps(apiKey) {
  if (typeof window === "undefined") return Promise.reject(new Error("No window"));
  if (window.google?.maps?.places) return Promise.resolve(window.google);
  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector("script[data-enr-google-maps]");
    if (existing) {
      existing.addEventListener("load", () => resolve(window.google));
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.enrGoogleMaps = "1";
    script.onload = () => resolve(window.google);
    script.onerror = () => {
      googleMapsPromise = null;
      reject(new Error("Could not load Google Maps"));
    };
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

function GoogleLocationPicker({ lat, lng, onPick }) {
  const mapHostRef = useRef(null);
  const searchRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onPickRef = useRef(onPick);
  const [error, setError] = useState(null);
  onPickRef.current = onPick;

  useEffect(() => {
    let cancelled = false;
    let clickListener;

    loadGoogleMaps(GOOGLE_KEY)
      .then((google) => {
        if (cancelled || !mapHostRef.current || !searchRef.current) return;

        const startLat = lat !== "" && Number.isFinite(Number(lat)) ? Number(lat) : DEFAULT_CENTER.lat;
        const startLng = lng !== "" && Number.isFinite(Number(lng)) ? Number(lng) : DEFAULT_CENTER.lng;

        const map = new google.maps.Map(mapHostRef.current, {
          center: { lat: startLat, lng: startLng },
          zoom: lat !== "" && lng !== "" ? 15 : 10,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        mapRef.current = map;

        const marker = new google.maps.Marker({
          map,
          position: { lat: startLat, lng: startLng },
          draggable: true,
          visible: lat !== "" && lng !== "",
        });
        markerRef.current = marker;

        const applyPick = (nextLat, nextLng, extras = {}) => {
          marker.setVisible(true);
          marker.setPosition({ lat: nextLat, lng: nextLng });
          map.panTo({ lat: nextLat, lng: nextLng });
          if (map.getZoom() < 14) map.setZoom(15);
          onPickRef.current?.({
            lat: nextLat,
            lng: nextLng,
            ...extras,
          });
        };

        autocomplete = new google.maps.places.Autocomplete(searchRef.current, {
          fields: ["geometry", "formatted_address", "name", "place_id", "address_components"],
          componentRestrictions: { country: ["us"] },
        });
        autocomplete.bindTo("bounds", map);
        autocomplete.addListener("place_changed", () => {
          const place = autocomplete.getPlace();
          if (!place?.geometry?.location) {
            setError("No location found for that search.");
            return;
          }
          setError(null);
          const nextLat = place.geometry.location.lat();
          const nextLng = place.geometry.location.lng();
          const comps = place.address_components || [];
          const findComp = (...types) =>
            comps.find((c) => types.some((t) => c.types?.includes(t)))?.long_name || "";
          applyPick(nextLat, nextLng, {
            address: place.formatted_address || "",
            city: findComp("locality", "postal_town", "sublocality", "administrative_area_level_3"),
            geoQuery: place.formatted_address || place.name || "",
            name: place.name || "",
          });
        });

        clickListener = map.addListener("click", (event) => {
          if (!event.latLng) return;
          setError(null);
          applyPick(event.latLng.lat(), event.latLng.lng());
        });

        marker.addListener("dragend", () => {
          const pos = marker.getPosition();
          if (!pos) return;
          applyPick(pos.lat(), pos.lng());
        });
      })
      .catch(() => {
        if (!cancelled) setError("Google Maps failed to load. Check VITE_GOOGLE_MAPS_API_KEY.");
      });

    return () => {
      cancelled = true;
      if (clickListener) clickListener.remove();
    };
  }, []); // init once

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || !window.google?.maps) return;
    if (lat === "" || lng === "") return;
    const nextLat = Number(lat);
    const nextLng = Number(lng);
    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
    const pos = { lat: nextLat, lng: nextLng };
    marker.setVisible(true);
    marker.setPosition(pos);
    map.panTo(pos);
  }, [lat, lng]);

  return (
    <div className="enr-adm-location-picker">
      <label className="enr-adm-location-picker-search">
        <span>Search Google Maps</span>
        <input
          ref={searchRef}
          type="search"
          placeholder="School, address, or place"
          autoComplete="off"
        />
      </label>
      <div ref={mapHostRef} className="enr-adm-location-picker-map" role="region" aria-label="Google Map" />
      {error ? <p className="enr-adm-error">{error}</p> : null}
      <p className="enr-adm-form-hint">Search or click the map to set latitude and longitude.</p>
    </div>
  );
}

function OsmLocationPicker({ lat, lng, onPick }) {
  const mapHostRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const onPickRef = useRef(onPick);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState(null);
  onPickRef.current = onPick;

  useEffect(() => {
    if (!mapHostRef.current) return undefined;

    const startLat = lat !== "" && Number.isFinite(Number(lat)) ? Number(lat) : DEFAULT_CENTER.lat;
    const startLng = lng !== "" && Number.isFinite(Number(lng)) ? Number(lng) : DEFAULT_CENTER.lng;

    const map = L.map(mapHostRef.current, {
      scrollWheelZoom: true,
      attributionControl: true,
    }).setView([startLat, startLng], lat !== "" && lng !== "" ? 15 : 10);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    mapRef.current = map;

    if (lat !== "" && lng !== "") {
      markerRef.current = L.circleMarker([startLat, startLng], {
        radius: 9,
        color: "#fff",
        weight: 2,
        fillColor: "#2bb673",
        fillOpacity: 1,
      }).addTo(map);
    }

    const applyPick = (nextLat, nextLng, extras = {}) => {
      if (markerRef.current) {
        markerRef.current.setLatLng([nextLat, nextLng]);
      } else {
        markerRef.current = L.circleMarker([nextLat, nextLng], {
          radius: 9,
          color: "#fff",
          weight: 2,
          fillColor: "#2bb673",
          fillOpacity: 1,
        }).addTo(map);
      }
      map.setView([nextLat, nextLng], Math.max(map.getZoom(), 15));
      onPickRef.current?.({ lat: nextLat, lng: nextLng, ...extras });
    };

    map.on("click", (event) => {
      setError(null);
      setResults([]);
      applyPick(event.latlng.lat, event.latlng.lng);
    });

    const onResize = () => map.invalidateSize();
    window.addEventListener("resize", onResize);
    const t1 = window.setTimeout(onResize, 80);
    const t2 = window.setTimeout(onResize, 320);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("resize", onResize);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []); // init once

  useEffect(() => {
    const map = mapRef.current;
    if (!map || lat === "" || lng === "") return;
    const nextLat = Number(lat);
    const nextLng = Number(lng);
    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
    if (markerRef.current) {
      markerRef.current.setLatLng([nextLat, nextLng]);
    } else {
      markerRef.current = L.circleMarker([nextLat, nextLng], {
        radius: 9,
        color: "#fff",
        weight: 2,
        fillColor: "#2bb673",
        fillOpacity: 1,
      }).addTo(map);
    }
    map.panTo([nextLat, nextLng]);
  }, [lat, lng]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 3) {
      setResults([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setError(null);
      try {
        const url = new URL("https://nominatim.openstreetmap.org/search");
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("q", q);
        url.searchParams.set("limit", "6");
        url.searchParams.set("addressdetails", "1");
        url.searchParams.set("countrycodes", "us");
        const res = await fetch(url.toString(), {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error("search failed");
        const data = await res.json();
        if (!cancelled) setResults(Array.isArray(data) ? data : []);
      } catch {
        if (!cancelled) {
          setResults([]);
          setError("Location search failed. Try again or click the map.");
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const pickResult = (item) => {
    const nextLat = Number(item.lat);
    const nextLng = Number(item.lon);
    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;
    setResults([]);
    setQuery(item.display_name || query);
    setError(null);
    const map = mapRef.current;
    if (map) {
      if (markerRef.current) {
        markerRef.current.setLatLng([nextLat, nextLng]);
      } else {
        markerRef.current = L.circleMarker([nextLat, nextLng], {
          radius: 9,
          color: "#fff",
          weight: 2,
          fillColor: "#2bb673",
          fillOpacity: 1,
        }).addTo(map);
      }
      map.setView([nextLat, nextLng], 15);
    }
    const addr = item.address || {};
    onPickRef.current?.({
      lat: nextLat,
      lng: nextLng,
      address: item.display_name || "",
      city: addr.city || addr.town || addr.village || addr.municipality || "",
      geoQuery: item.display_name || "",
      name: item.name || item.display_name?.split(",")[0] || "",
    });
  };

  return (
    <div className="enr-adm-location-picker">
      <label className="enr-adm-location-picker-search">
        <span>Search map</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="School, address, or place"
          autoComplete="off"
        />
      </label>
      {results.length ? (
        <ul className="enr-adm-location-picker-results">
          {results.map((item) => (
            <li key={`${item.place_id}-${item.osm_id}`}>
              <button type="button" onClick={() => pickResult(item)}>
                {item.display_name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {searching ? <p className="enr-adm-form-hint">Searching…</p> : null}
      <div ref={mapHostRef} className="enr-adm-location-picker-map" role="region" aria-label="Location map" />
      {error ? <p className="enr-adm-error">{error}</p> : null}
      <p className="enr-adm-form-hint">
        {GOOGLE_KEY
          ? "Search or click the map to set latitude and longitude."
          : "Set VITE_GOOGLE_MAPS_API_KEY for Google Maps search. Until then, search uses OpenStreetMap."}
      </p>
    </div>
  );
}

/**
 * Right-hand location picker for Add Location.
 * Uses Google Maps Places when VITE_GOOGLE_MAPS_API_KEY is set; otherwise OSM search.
 */
export default function LocationPickerMap({ lat = "", lng = "", onPick }) {
  if (GOOGLE_KEY) {
    return <GoogleLocationPicker lat={lat} lng={lng} onPick={onPick} />;
  }
  return <OsmLocationPicker lat={lat} lng={lng} onPick={onPick} />;
}
