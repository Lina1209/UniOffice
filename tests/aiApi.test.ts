import { afterEach, describe, expect, it, vi } from "vitest";
import handler from "../api/ai/chat";

function responseMock() {
  const response = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis()
  };
  return response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AI chat API safeguards", () => {
  it("rejects an oversized already-parsed JSON body", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await handler({
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.101" },
      body: {
        provider: "deepseek",
        module: "writer",
        message: "x".repeat(70_000)
      }
    }, response);

    expect(response.status).toHaveBeenCalledWith(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns a gateway timeout when an AI provider times out", async () => {
    const response = responseMock();
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(
      Object.assign(new Error("timed out"), { name: "TimeoutError" })
    ));

    await handler({
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.102" },
      body: {
        provider: "deepseek",
        module: "writer",
        message: "Проверь документ",
        context: "",
        history: []
      }
    }, response);

    expect(response.status).toHaveBeenCalledWith(504);
    expect(response.json).toHaveBeenCalledWith({
      error: "AI-провайдер не ответил вовремя. Попробуйте ещё раз."
    });
  });
});
