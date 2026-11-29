const SITE = "https://proceilings.jeremy-dufur.workers.dev";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/posts") {
      return handlePosts(request, env);
    }
    if (url.pathname.startsWith("/api/posts/")) {
      return handleSinglePost(request, env, url.pathname.slice(11));
    }
    const target = new URL(url.pathname + url.search, SITE);
    return fetch(new Request(target, request));
  }
};

async function handlePosts(request, env) {
  if (request.method === "GET") {
    const index = await loadIndex(env);
    const url = new URL(request.url);
    if (url.searchParams.get("full") === "1") {
      const full = [];
      for (const item of index) {
        const post = await env.POSTS.get("post:" + item.id, "json");
        if (post) full.push(post);
      }
      return json(full);
    }
    // Light list — no photo data
    const light = [];
    for (const item of index) {
      const post = await env.POSTS.get("post:" + item.id, "json");
      if (!post) continue;
      const photos = Array.isArray(post.photos) ? post.photos : [];
      light.push({
        id: post.id,
        created: post.created,
        title: post.title,
        description: post.description,
        photoCount: photos.length,
        thumbnails: Array.isArray(post.thumbs) && post.thumbs.length ? post.thumbs.slice(0, 4) : []
      });
    }
    return json(light);
  }

  if (request.method === "POST") {
    if (!isStaff(request)) return json({ error: "Sign in required" }, 401);
    const body = await request.json();
    const post = {
      id: Date.now().toString(),
      created: Date.now(),
      title: String(body.title || "Job").slice(0, 120),
      description: String(body.description || "").slice(0, 1000),
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 25) : [],
      thumbs: Array.isArray(body.thumbs) ? body.thumbs.slice(0, 25) : []
    };
    await env.POSTS.put("post:" + post.id, JSON.stringify(post));
    const index = await loadIndex(env);
    index.unshift({ id: post.id, created: post.created, title: post.title });
    await env.POSTS.put("index", JSON.stringify(index));
    return json({ ok: true, id: post.id });
  }

  if (request.method === "PUT") {
    if (!isStaff(request)) return json({ error: "Sign in required" }, 401);
    const body = await request.json();
    const existing = await env.POSTS.get("post:" + body.id, "json");
    if (!existing) return json({ error: "Post not found" }, 404);
    const updated = {
      ...existing,
      title: String(body.title || existing.title).slice(0, 120),
      description: String(body.description || "").slice(0, 1000),
      photos: Array.isArray(body.photos) ? body.photos.slice(0, 25) : existing.photos,
      thumbs: Array.isArray(body.thumbs) ? body.thumbs.slice(0, 25) : existing.thumbs,
      updated: Date.now()
    };
    await env.POSTS.put("post:" + body.id, JSON.stringify(updated));
    const index = await loadIndex(env);
    const idx = index.findIndex(function (p) { return p.id === body.id; });
    if (idx !== -1) {
      index[idx].title = updated.title;
      await env.POSTS.put("index", JSON.stringify(index));
    }
    return json({ ok: true });
  }

  if (request.method === "DELETE") {
    if (!isStaff(request)) return json({ error: "Sign in required" }, 401);
    const body = await request.json();
    await env.POSTS.delete("post:" + body.id);
    const index = (await loadIndex(env)).filter(function (p) { return p.id !== body.id; });
    await env.POSTS.put("index", JSON.stringify(index));
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
}

async function handleSinglePost(request, env, id) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const post = await env.POSTS.get("post:" + id, "json");
  if (!post) return json({ error: "Not found" }, 404);
  return json(post);
}

function isStaff() {
  return true;
}

async function loadIndex(env) {
  const raw = await env.POSTS.get("index");
  if (raw) return JSON.parse(raw);
  // One-time migration from old "list" key
  const old = await env.POSTS.get("list");
  if (!old) return [];
  const posts = JSON.parse(old);
  const index = [];
  for (const post of posts) {
    if (!post.id) continue;
    await env.POSTS.put("post:" + post.id, JSON.stringify(post));
    index.push({ id: post.id, created: post.created || 0, title: post.title || "" });
  }
  await env.POSTS.put("index", JSON.stringify(index));
  return index;
}

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" }
  });
}
