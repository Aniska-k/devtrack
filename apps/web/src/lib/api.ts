export type ApiHealth = {
  status: "ok";
};

function isApiHealth(value: unknown): value is ApiHealth {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    value.status === "ok"
  );
}

export async function getApiHealth(signal: AbortSignal): Promise<ApiHealth> {
  const response = await fetch("/api/v1/health/live", { signal });

  if (!response.ok) {
    throw new Error(`API health check failed with HTTP ${response.status}.`);
  }

  const result: unknown = await response.json();

  if (!isApiHealth(result)) {
    throw new Error("API health check returned an unexpected response.");
  }

  return result;
}
