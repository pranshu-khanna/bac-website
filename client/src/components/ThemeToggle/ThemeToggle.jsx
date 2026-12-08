import { useTheme } from "../../context/ThemeContext";
import "./ThemeToggle.scss";

/**
 * Sun / moon control for light ↔ dark theme.
 * @param {{ className?: string }} props
 */
export default function ThemeToggle({ className = "" }) {
  const { toggleTheme, isDark } = useTheme();
  return (
    <button
      type="button"
      className={`theme-toggle${className ? ` ${className}` : ""}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleTheme();
      }}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
    >
      <span className="theme-toggle-icon" aria-hidden="true">
        {isDark ? "☀" : "☾"}
      </span>
    </button>
  );
}
