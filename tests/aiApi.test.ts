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

  it("rejects malformed JSON without reaching the limiter or provider", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await handler({
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.111" },
      body: "{invalid json"
    }, response);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({error:"Некорректный JSON в запросе."});
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an oversized raw JSON body before parsing", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await handler({
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.112" },
      body: JSON.stringify({provider:"deepseek",module:"writer",message:"x".repeat(70_000)})
    }, response);

    expect(response.status).toHaveBeenCalledWith(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not spend the shared limiter quota on invalid request fields", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", fetchMock);

    await handler({
      method: "POST",
      headers: {"x-real-ip":"198.51.100.113"},
      body: {provider:"unknown",module:"writer",message:"Проверка"}
    }, response);

    expect(response.status).toHaveBeenCalledWith(400);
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

  it("returns a safe gateway error when a provider returns invalid JSON", async () => {
    const response = responseMock();
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: vi.fn().mockRejectedValue(new SyntaxError("invalid JSON"))
    }));
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.103"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(502);
    expect(response.json).toHaveBeenCalledWith({error:"AI-провайдер вернул пустой или некорректный ответ."});
  });

  it("preserves provider rate-limit status without exposing upstream details", async () => {
    const response = responseMock();
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 429,
      json: vi.fn().mockRejectedValue(new SyntaxError("invalid JSON"))
    }));
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.104"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(429);
    expect(response.json).toHaveBeenCalledWith({error:"AI-провайдер временно ограничил запросы. Подождите и попробуйте снова."});
  });


  it("normalizes provider server failures to a safe gateway response", async () => {
    const response = responseMock();
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 500,
      json: vi.fn().mockResolvedValue({error:{message:"sensitive upstream diagnostic"}})
    }));
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.105"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(502);
    expect(response.json).toHaveBeenCalledWith({error:"Не удалось получить ответ от AI-провайдера."});
  });

  it("handles malformed Google provider error bodies without throwing", async () => {
    const response = responseMock();
    vi.stubEnv("GOOGLE_AI_API_KEY", "test-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 503,
      json: vi.fn().mockRejectedValue(new SyntaxError("invalid JSON"))
    }));
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.106"},body:{
      provider:"google",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(502);
    expect(response.json).toHaveBeenCalledWith({error:"Не удалось получить ответ от AI-провайдера."});
  });

  it("blocks Ollama HTTP endpoints in Vercel deployments", async () => {
    const response = responseMock();
    const fetchMock = vi.fn().mockResolvedValue({ok:true,json:vi.fn().mockResolvedValue({result:[1,1]})});
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("OLLAMA_BASE_URL", "http://ollama.example.com:11434");
    vi.stubEnv("OLLAMA_ALLOWED_HOSTS", "ollama.example.com");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.107"},body:{
      provider:"ollama",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("blocks Ollama hosts that are not explicitly allowlisted in Vercel", async () => {
    const response = responseMock();
    const fetchMock = vi.fn().mockResolvedValue({ok:true,json:vi.fn().mockResolvedValue({result:[1,1]})});
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("OLLAMA_BASE_URL", "https://unexpected.example.com");
    vi.stubEnv("OLLAMA_ALLOWED_HOSTS", "ollama.example.com");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.108"},body:{
      provider:"ollama",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("allows an explicitly allowlisted HTTPS Ollama host in Vercel", async () => {
    const response = responseMock();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ok:true,json:vi.fn().mockResolvedValue({result:[1,1]})})
      .mockResolvedValueOnce({ok:true,status:200,json:vi.fn().mockResolvedValue({message:{content:'{"reply":"Готово","action":null}'}})});
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("OLLAMA_BASE_URL", "https://ollama.example.com");
    vi.stubEnv("OLLAMA_ALLOWED_HOSTS", "ollama.example.com");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.109"},body:{
      provider:"ollama",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].redirect).toBe("error");
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("rejects Ollama base URLs containing a path, query, or fragment", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("OLLAMA_BASE_URL", "https://ollama.example.com/redirect?next=internal");
    vi.stubEnv("OLLAMA_ALLOWED_HOSTS", "ollama.example.com");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.110"},body:{
      provider:"ollama",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed on Vercel when the shared Redis limiter is not configured", async () => {
    const response = responseMock();
    const fetchMock = vi.fn();
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.121"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ"
    }}, response);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the shared Redis limiter before calling an AI provider", async () => {
    const response = responseMock();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ok:true,json:vi.fn().mockResolvedValue({result:[1,1]})})
      .mockResolvedValueOnce({ok:true,status:200,json:vi.fn().mockResolvedValue({
        choices:[{message:{content:'{"reply":"Готово","action":null}'}}]
      })});
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("DEEPSEEK_API_KEY", "test-key");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.122"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(expect.arrayContaining(["EVAL"]));
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("keeps the Google API key out of the request URL", async () => {
    const response = responseMock();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ok:true,json:vi.fn().mockResolvedValue({result:[1,1]})})
      .mockResolvedValueOnce({ok:true,status:200,json:vi.fn().mockResolvedValue({
        candidates:[{content:{parts:[{text:"{\\\"reply\\\":\\\"Готово\\\",\\\"action\\\":null}"}]}}]
      })});
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubEnv("GOOGLE_AI_API_KEY", "test-google-secret");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-real-ip":"198.51.100.125"},body:{
      provider:"google",module:"writer",message:"Проверь документ",context:"",history:[]
    }}, response);
    const [url,init] = fetchMock.mock.calls[1];
    expect(url).not.toContain("test-google-secret");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe("test-google-secret");
    expect(init.redirect).toBe("error");
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("blocks requests after the shared Redis daily or minute limit", async () => {
    const response = responseMock();
    const fetchMock = vi.fn().mockResolvedValue({
      ok:true,json:vi.fn().mockResolvedValue({result:[13,13]})
    });
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.123"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ"
    }}, response);
    expect(response.status).toHaveBeenCalledWith(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the shared Redis limiter is unavailable", async () => {
    const response = responseMock();
    const fetchMock = vi.fn().mockRejectedValue(new Error("Redis unavailable"));
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", fetchMock);
    await handler({method:"POST",headers:{"x-forwarded-for":"198.51.100.124"},body:{
      provider:"deepseek",module:"writer",message:"Проверь документ"
    }}, response);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses Vercel's trusted client IP header instead of a forwarded IP supplied by the client", async () => {
    const response = responseMock();
    const fetchMock = vi.fn().mockResolvedValue({
      ok:true,json:vi.fn().mockResolvedValue({result:[13,1]})
    });
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
    vi.stubGlobal("fetch", fetchMock);
    await handler({
      method:"POST",
      headers:{
        "x-real-ip":"198.51.100.201",
        "x-forwarded-for":"203.0.113.77"
      },
      body:{provider:"deepseek",module:"writer",message:"Проверь документ"}
    }, response);
    const redisCommand = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(redisCommand[3]).toBe("unioffice:ai:minute:198.51.100.201");
    expect(redisCommand[3]).not.toContain("203.0.113.77");
    expect(response.status).toHaveBeenCalledWith(429);
  });

});
