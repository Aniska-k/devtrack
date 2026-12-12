import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiError,
  getApiHealth,
  getCurrentUser,
  loginUser,
  registerUser,
  type ApiUser,
} from "./lib/api";
import WorkspaceDashboard from "./WorkspaceDashboard";

type Page = "login" | "register" | "app";
type ConnectionState = "checking" | "connected" | "unavailable";

function currentPage(): Page {
  if (window.location.pathname === "/register") return "register";
  if (window.location.pathname === "/app") return "app";
  return "login";
}

export default function App() {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [page, setPage] = useState<Page>(currentPage);
  const [connection, setConnection] = useState<ConnectionState>("checking");
  const [formError, setFormError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const authRequestInFlight = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void getApiHealth(controller.signal)
      .then(() => setConnection("connected"))
      .catch(() => { if (!controller.signal.aborted) setConnection("unavailable"); });
    void getCurrentUser()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setSessionLoading(false));
    const onPopState = () => setPage(currentPage());
    window.addEventListener("popstate", onPopState);
    return () => {
      controller.abort();
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  function navigate(next: Page) {
    const path = next === "app" ? "/app" : `/${next}`;
    window.history.pushState({}, "", path);
    setPage(next);
  }

  useEffect(() => {
    if (sessionLoading) return;
    if (page === "app" && !user) navigate("login");
    if ((page === "login" || page === "register") && user) navigate("app");
  }, [page, sessionLoading, user]);

  const statusText = {
    checking: "Checking API connection…",
    connected: "API connected",
    unavailable: "API unavailable",
  }[connection];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (page === "register" && new TextEncoder().encode(password).length > 72) {
      setFormError("Password must be 72 bytes or fewer. Try using fewer non-English characters.");
      return;
    }
    if (authRequestInFlight.current) return;
    authRequestInFlight.current = true;
    setAuthSubmitting(true);
    try {
      const account = page === "register"
        ? await registerUser({ name: String(form.get("name") ?? "").trim(), email, password })
        : await loginUser({ email, password });
      setUser(account);
      navigate("app");
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "Unable to connect. Please try again.");
    } finally {
      authRequestInFlight.current = false;
      setAuthSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    setFormError("");
    await submit(event);
  }

  if (sessionLoading) {
    return <main className="page"><p className="loading" role="status">Loading your workspace…</p></main>;
  }
  if (page === "app" && user) {
    return <WorkspaceDashboard user={user} onLogout={() => { setUser(null); navigate("login"); }} />;
  }

  return (
    <main className="page">
      <section className="auth-card" aria-labelledby="page-title">
        <a className="brand" href={user ? "/app" : "/login"} onClick={(event) => { event.preventDefault(); navigate(user ? "app" : "login"); }} aria-label="DevTrack home">
          <span className="brand-mark" aria-hidden="true">D</span>
          <span>DevTrack</span>
        </a>
        <p className={`connection connection--${connection}`} role="status" aria-live="polite">
          <span className="connection__indicator" aria-hidden="true" />{statusText}
        </p>
        <AuthForm
          key={page}
          mode={page === "register" ? "register" : "login"}
          error={formError}
          onSubmit={(event) => void handleSubmit(event)}
          isSubmitting={authSubmitting}
          onNavigate={(next) => { setFormError(""); navigate(next); }}
        />
      </section>
      <p className="page-note">A calmer way to move your work forward.</p>
    </main>
  );
}

function AuthForm({
  mode,
  error,
  onSubmit,
  isSubmitting,
  onNavigate,
}: {
  mode: "login" | "register";
  error: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  isSubmitting: boolean;
  onNavigate: (page: "login" | "register") => void;
}) {
  const registering = mode === "register";
  const [passwordVisible, setPasswordVisible] = useState(false);
  return (
    <div className="form-content">
      <p className="eyebrow">Developer workspace</p>
      <h1 id="page-title">{registering ? "Create your account" : "Welcome back"}</h1>
      <p className="description">
        {registering ? "Start organizing your projects and the work ahead." : "Sign in to pick up where your team left off."}
      </p>
      <form className="auth-form" onSubmit={onSubmit}>
        {registering && (
          <label className="field">
            <span>Your name</span>
            <input name="name" type="text" autoComplete="name" maxLength={80} required />
          </label>
        )}
        <label className="field">
          <span>Email address</span>
          <input name="email" type="email" autoComplete="email" maxLength={254} required />
        </label>
        <label className="field">
          <span>Password</span>
          <span className="password-input">
            <input
              className="password-input__field"
              name="password"
              type={passwordVisible ? "text" : "password"}
              autoComplete={registering ? "new-password" : "current-password"}
              minLength={registering ? 8 : 1}
              maxLength={72}
              required
            />
            <button
              className="password-toggle"
              type="button"
              aria-label={passwordVisible ? "Hide password" : "Show password"}
              aria-pressed={passwordVisible}
              onClick={() => setPasswordVisible((visible) => !visible)}
            >
              <PasswordVisibilityIcon visible={passwordVisible} />
            </button>
          </span>
          {registering && <small>Use at least 8 characters.</small>}
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
          {isSubmitting ? "Please wait…" : registering ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="switch-prompt">
        {registering ? "Already have an account?" : "New to DevTrack?"}{" "}
        <button className="text-button" disabled={isSubmitting} onClick={() => onNavigate(registering ? "login" : "register")}>
          {registering ? "Sign in" : "Create an account"}
        </button>
      </p>
    </div>
  );
}

function PasswordVisibilityIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {visible ? (
        <>
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 002.8 2.8" />
          <path d="M9.9 5.2A11 11 0 0112 5c6.4 0 10 7 10 7a15 15 0 01-4.1 4.8" />
          <path d="M6.6 6.6C3.6 8.5 2 12 2 12s3.6 7 10 7a10 10 0 004-.8" />
        </>
      )}
    </svg>
  );
}
