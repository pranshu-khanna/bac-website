import { useCallback, useEffect, useRef, useState } from "react";
import api from "../../axios";
import { useAuth } from "../../context/AuthContext";

const PAGE_SIZE = 10;

function errorText(err, fallback) {
  return err?.response?.data?.error || fallback;
}

function joined(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/**
 * Role action with a two-step confirmation ("Make admin" -> "Confirm" / "Cancel"), so a stray click can't
 * change someone's access. Disabled with an explanation when it isn't allowed (e.g. removing yourself).
 */
function RoleButton({ user, isSelf, busyId, confirmId, onAsk, onCancel, onConfirm }) {
  const makeAdmin = !user.isEnrichmentAdmin;
  const busy = busyId === user.id;

  if (confirmId === user.id) {
    return (
      <span className="enr-adm-roles-confirm">
        <span>{makeAdmin ? "Grant admin access?" : "Remove admin access?"}</span>
        <button
          type="button"
          className={makeAdmin ? "enr-adm-btn-primary" : "enr-adm-btn-danger"}
          disabled={busy}
          onClick={() => onConfirm(user)}
        >
          {busy ? "Saving…" : "Confirm"}
        </button>
        <button type="button" className="enr-adm-btn-ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </span>
    );
  }

  if (!makeAdmin && isSelf) {
    return (
      <button
        type="button"
        className="enr-adm-btn-ghost"
        disabled
        title="You can't remove your own admin access. Ask another admin to do it."
      >
        Remove admin
      </button>
    );
  }

  return (
    <button
      type="button"
      className={makeAdmin ? "enr-adm-btn-primary" : "enr-adm-btn-danger"}
      disabled={busyId != null}
      onClick={() => onAsk(user.id)}
    >
      {makeAdmin ? "Make admin" : "Remove admin"}
    </button>
  );
}

function UserTable({ users, emptyText, currentUserId, ...actions }) {
  if (!users.length) return <p className="enr-adm-muted enr-adm-roles-empty">{emptyText}</p>;
  return (
    <div className="enr-adm-roles-table-wrap">
      <table className="enr-adm-roles-table">
        <thead>
          <tr>
            <th>User</th>
            <th>Sign-in</th>
            <th>Joined</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => {
            const isSelf = Number(u.id) === Number(currentUserId);
            return (
              <tr key={u.id}>
                <td>
                  <strong>
                    {u.name || u.email}
                    {isSelf ? <span className="enr-adm-roles-you">You</span> : null}
                  </strong>
                  {u.name ? <small>{u.email}</small> : null}
                </td>
                <td>{u.signIn}</td>
                <td>{joined(u.createdAt)}</td>
                <td className="enr-adm-roles-actions">
                  <RoleButton user={u} isSelf={isSelf} {...actions} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminUserRoles() {
  const { user: me } = useAuth();

  const [admins, setAdmins] = useState([]);
  const [adminsLoading, setAdminsLoading] = useState(true);

  const [others, setOthers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // debounced copy of `query`
  const [othersLoading, setOthersLoading] = useState(true);

  const [confirmId, setConfirmId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const requestSeq = useRef(0);

  // Debounce typing so we don't query on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const loadAdmins = useCallback(async () => {
    try {
      const { data } = await api.get("/enrichment/admin/users", {
        params: { admin: "yes", pageSize: 50 },
      });
      setAdmins(data.users || []);
    } catch (err) {
      setError(errorText(err, "Could not load admins."));
    } finally {
      setAdminsLoading(false);
    }
  }, []);

  const loadOthers = useCallback(async () => {
    const seq = ++requestSeq.current;
    setOthersLoading(true);
    try {
      const { data } = await api.get("/enrichment/admin/users", {
        params: { admin: "no", q: search || undefined, page, pageSize: PAGE_SIZE },
      });
      if (seq !== requestSeq.current) return; // a newer search superseded this one
      setOthers(data.users || []);
      setTotal(data.total || 0);
    } catch (err) {
      if (seq === requestSeq.current) setError(errorText(err, "Could not load users."));
    } finally {
      if (seq === requestSeq.current) setOthersLoading(false);
    }
  }, [search, page]);

  useEffect(() => {
    loadAdmins();
  }, [loadAdmins]);
  useEffect(() => {
    loadOthers();
  }, [loadOthers]);

  async function setRole(user) {
    const makeAdmin = !user.isEnrichmentAdmin;
    setBusyId(user.id);
    setError(null);
    setMessage(null);
    try {
      await api.put(`/enrichment/admin/users/${user.id}/enrichment-admin`, { admin: makeAdmin });
      setMessage(
        makeAdmin
          ? `${user.name || user.email} is now an admin.`
          : `${user.name || user.email} is no longer an admin.`,
      );
      setConfirmId(null);
      await Promise.all([loadAdmins(), loadOthers()]);
    } catch (err) {
      setError(errorText(err, "Could not update the role."));
      setConfirmId(null);
    } finally {
      setBusyId(null);
    }
  }

  const actions = {
    currentUserId: me?.id,
    busyId,
    confirmId,
    onAsk: (id) => {
      setError(null);
      setMessage(null);
      setConfirmId(id);
    },
    onCancel: () => setConfirmId(null),
    onConfirm: setRole,
  };

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);

  return (
    <>
      {message ? <p className="enr-adm-toast">{message}</p> : null}
      {error ? <p className="enr-adm-error">{error}</p> : null}

      <section className="enr-adm-roles-section" aria-labelledby="enr-roles-admins">
        <h3 id="enr-roles-admins">
          Admins <span className="enr-adm-roles-count">{adminsLoading ? "" : admins.length}</span>
        </h3>
        <p className="enr-adm-form-hint">
          People with enrichment admin access. Changes take effect immediately, even for someone who is
          already signed in.
        </p>
        {adminsLoading ? (
          <p className="enr-adm-muted">Loading admins…</p>
        ) : (
          <UserTable users={admins} emptyText="No admins yet." {...actions} />
        )}
      </section>

      <section className="enr-adm-roles-section" aria-labelledby="enr-roles-others">
        <h3 id="enr-roles-others">
          Other users <span className="enr-adm-roles-count">{othersLoading && !others.length ? "" : total}</span>
        </h3>
        <p className="enr-adm-form-hint">Registered users who are not admins. Search to find someone, then make them an admin.</p>

        <label className="enr-adm-search enr-adm-roles-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or email"
            aria-label="Search users by name or email"
          />
        </label>

        {othersLoading && !others.length ? (
          <p className="enr-adm-muted">Loading users…</p>
        ) : (
          <UserTable
            users={others}
            emptyText={search ? `No users match “${search}”.` : "Every registered user is already an admin."}
            {...actions}
          />
        )}

        {total > 0 ? (
          <div className="enr-adm-logging-foot">
            <span>
              Showing {from}–{to} of {total}
            </span>
            {pageCount > 1 ? (
              <span className="enr-adm-pager">
                <button type="button" disabled={page <= 1 || othersLoading} onClick={() => setPage((p) => p - 1)}>
                  ‹
                </button>
                <button type="button" className="is-active" disabled>
                  {page} / {pageCount}
                </button>
                <button
                  type="button"
                  disabled={page >= pageCount || othersLoading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  ›
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
      </section>
    </>
  );
}
