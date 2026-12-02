export async function onRequestPost({ request, env }) {
  try {
    const data = await request.json();
    const message = (data.message || "").trim();
    if (!message) {
      return Response.json({ error: "Message is required" }, { status: 400 });
    }
    const id = `weather_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    const entry = {
      id,
      app: "SG Weather",
      name: (data.name || "Anonymous").trim(),
      email: (data.email || "").trim(),
      message,
      createdAt: new Date().toISOString()
    };
    await env.FEEDBACK_KV.put(id, JSON.stringify(entry));
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const pw = url.searchParams.get("pw");
  if (!pw || pw !== env.ADMIN_PASSWORD) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const list = await env.FEEDBACK_KV.list({ prefix: "weather_" });
  const items = await Promise.all(
    list.keys.map(async (k) => JSON.parse(await env.FEEDBACK_KV.get(k.name)))
  );
  items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return Response.json({ items });
}

export async function onRequestDelete({ request, env }) {
  const url = new URL(request.url);
  const pw = url.searchParams.get("pw");
  const id = url.searchParams.get("id");
  if (!pw || pw !== env.ADMIN_PASSWORD) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (id) await env.FEEDBACK_KV.delete(id);
  return Response.json({ ok: true });
}
