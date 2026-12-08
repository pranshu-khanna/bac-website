import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Logo from "../Logo/Logo";
import Nav from "../Nav/Nav";
import { useAuth } from "../../context/AuthContext";
import ThemeToggle from "../ThemeToggle/ThemeToggle";
import NotificationFeed from "../NotificationFeed/NotificationFeed";
import "./Header.scss";

function initialsFor(user) {
  const name = String(user?.name || "").trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase();
  }
  const email = String(user?.email || "").trim();
  return (email.slice(0, 2) || "?").toUpperCase();
}

export default function Header() {
  const { user, isAuthenticated, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
    setNotifOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointer = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const goHomeTop = (event) => {
    event.preventDefault();
    navigate("/");
    if (pathname === "/") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate("/login");
  };

  return (
    <header className="header">
      <div className="header-top">
        <div className="header-top-inner constrain">
          <ThemeToggle className="header-top-btn" />
          <NotificationFeed
            buttonClassName="header-top-btn"
            open={notifOpen}
            onOpenChange={(next) => {
              setNotifOpen(next);
              if (next) setMenuOpen(false);
            }}
          />

          {isAuthenticated ? (
            <div className="header-account-menu" ref={menuRef}>
              <button
                type="button"
                className="header-account-trigger"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
              >
                <span className="header-account-avatar" aria-hidden>
                  {initialsFor(user)}
                </span>
                <span className="header-account-name">
                  {user?.name?.trim()?.split(/\s+/)[0] || user?.email?.split("@")[0] || "Account"}
                </span>
              </button>
              {menuOpen ? (
                <div className="header-account-dropdown" role="menu">
                  <Link role="menuitem" to="/account" onClick={() => setMenuOpen(false)}>
                    Dashboard
                  </Link>
                  <Link role="menuitem" to="/account/me" onClick={() => setMenuOpen(false)}>
                    My Account
                  </Link>
                  <button type="button" role="menuitem" onClick={handleLogout}>
                    Log Out
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <Link className="header-top-link header-account-link" to="/login" aria-label="Account">
              <svg className="header-account-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="8" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
                <path
                  d="M5.5 19.25c1.6-3.1 3.95-4.5 6.5-4.5s4.9 1.4 6.5 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </Link>
          )}
        </div>
      </div>

      <div className="header-main constrain">
        <Link to="/" className="logo-link" onClick={goHomeTop}>
          <Logo />
        </Link>
        <Nav />
      </div>
    </header>
  );
}
