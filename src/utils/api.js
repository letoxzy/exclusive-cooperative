const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";


export { API_URL };
export const API_ORIGIN = API_URL.replace(/\/api\/?$/, "");

async function request(path, { method = "GET", body, token, isFormData } = {}) {
  const headers = {};
  if (!isFormData) headers["Content-Type"] = "application/json";
  if (token && token !== "cookie") headers["Authorization"] = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: "include", // send the login cookie with every request
      body: isFormData ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const error = new Error(
      "No network. Check your internet connection and try again.",
    );
    error.code = "NETWORK_ERROR";
    throw error;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.message || "Something went wrong");
    error.code = data.code;
    error.lockedUntil = data.lockedUntil;
    error.status = res.status;
    error.retryAfterSeconds = data.retryAfterSeconds;
    error.attemptsLeft = data.attemptsLeft;

    if (data.code === "SERVICE_UNAVAILABLE") {
      error.service = data.service;
      window.dispatchEvent(
        new CustomEvent("service-unavailable", {
          detail: { service: data.service, message: error.message },
        }),
      );
    }

    throw error;
  }
  return data;
}

export default request;