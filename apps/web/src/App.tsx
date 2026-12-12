import { useEffect, useState } from "react";
import { getApiHealth } from "./lib/api";

type ConnectionState = "checking" | "connected" | "unavailable";

export default function App() {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("checking");

  useEffect(() => {
    const controller = new AbortController();

    void getApiHealth(controller.signal)
      .then(() => setConnectionState("connected"))
      .catch(() => {
        if (!controller.signal.aborted) {
          setConnectionState("unavailable");
        }
      });

    return () => controller.abort();
  }, []);

  const statusText = {
    checking: "Checking API connection…",
    connected: "API connected",
    unavailable: "API unavailable",
  }[connectionState];

  return (
    <main className="page">
      <section className="welcome" aria-labelledby="page-title">
        <p className="eyebrow">Developer workspace</p>
        <h1 id="page-title">DevTrack</h1>
        <p className="description">
          A calm place to organize projects and keep track of the work that
          moves them forward.
        </p>
        <p
          className={`connection connection--${connectionState}`}
          role="status"
          aria-live="polite"
        >
          <span className="connection__indicator" aria-hidden="true" />
          {statusText}
        </p>
      </section>
    </main>
  );
}
