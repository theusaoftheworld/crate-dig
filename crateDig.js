// NAME: Crate Dig
// DESCRIPTION: Swipe through songs, keep the good ones, collect badges, share your taste.
// AUTHOR: theusaoftheworld

(function crateDig() {
  const S = window.Spicetify;
  if (!S?.Player || !S?.Platform?.PlaylistAPI || !S?.Platform?.RootlistAPI || !S?.CosmosAsync || !S?.Topbar || !S?.LocalStorage) {
    setTimeout(crateDig, 300);
    return;
  }

  const KEY = "cratedig:data";
  const FOLDER = "Crate Dig";
  const PLAYLIST = "Crate Dig finds";
  const PREVIEW_AT = 0.3;
  const ARTIST_AT = 5;
  const GENRE_HASH = "9f8134ef565e78621f1e1793555bd6633c5ac144ae0f89604ed3ae3f80b3c8e6";

  const BADGES = [
    ["first", "First find", "Keep your first song", (d) => d.rights >= 1],
    ["picky", "Hard to please", "Pass on 25 in a row", (d) => d.streakL >= 25],
    ["easy", "Easy to please", "Keep 25 in a row", (d) => d.streakR >= 25],
    ["g5", "Branching out", "Keep songs from 5 genres", (d) => genreCount(d) >= 5],
    ["g15", "All over the shop", "Keep songs from 15 genres", (d) => genreCount(d) >= 15],
    ["g30", "No fixed address", "Keep songs from 30 genres", (d) => genreCount(d) >= 30],
    ["loyal", "Regular", "Keep 5 songs by one artist", (d) => Object.values(countArtists(d)).some((a) => a.n >= 5)],
    ["s100", "100 deep", "Swipe 100 songs", (d) => d.swipes >= 100],
    ["s500", "500 deep", "Swipe 500 songs", (d) => d.swipes >= 500],
    ["s1000", "1,000 deep", "Swipe 1,000 songs", (d) => d.swipes >= 1000],
    ["night", "After hours", "Swipe between midnight and 5am", (d) => d.night],
  ];

  const fresh = () => ({ seen: [], matches: [], swipes: 0, rights: 0, streakR: 0, streakL: 0, night: false, artists: {}, badges: {}, playlist: null });
  let storeKey = KEY;
  let data = fresh();
  let seen = new Set();

  async function accountId() {
    try {
      const user = await S.Platform.UserAPI.getUser();
      if (user?.username || user?.uri) return user.username || user.uri.split(":").pop();
    } catch {}
    try { return (await S.CosmosAsync.get("https://api.spotify.com/v1/me"))?.id || null; }
    catch { return null; }
  }

  function load(id) {
    storeKey = id ? `${KEY}:${id}` : KEY;
    try {
      let saved = S.LocalStorage.get(storeKey);
      if (id && !saved) {
        saved = S.LocalStorage.get(KEY);
        const swiped = JSON.parse(S.LocalStorage.get("songswipe:seen")) || [];
        if (!saved && swiped.length) saved = JSON.stringify({ seen: swiped });
        if (saved) {
          S.LocalStorage.set(storeKey, saved);
          S.LocalStorage.remove(KEY);
          S.LocalStorage.remove("songswipe:seen");
        }
      }
      data = { ...fresh(), ...JSON.parse(saved) };
    } catch { data = fresh(); }
    seen = new Set(data.seen);
  }
  function save() {
    data.seen = [...seen].slice(-3000);
    data.matches = data.matches.slice(-500);
    try { S.LocalStorage.set(storeKey, JSON.stringify(data)); } catch (e) { console.error("[Crate Dig]", e); }
  }

  function genreCount(d) { return new Set(d.matches.flatMap((m) => m.genres || [])).size; }
  function countArtists(d) {
    const out = {};
    for (const m of d.matches) {
      for (const a of m.artists || []) (out[a.uri] ||= { name: a.name, n: 0 }).n++;
    }
    return out;
  }
  function checkBadges() {
    for (const [id, name, , test] of BADGES) {
      if (!data.badges[id] && test(data)) {
        data.badges[id] = Date.now();
        S.showNotification(`Badge unlocked: ${name}`);
      }
    }
    save();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const imageUrl = (track) => {
    const images = track.album?.images || [];
    const url = images[images.length - 1]?.url || images[0]?.url || "";
    return url.replace("spotify:image:", "https://i.scdn.co/image/");
  };

  async function radio(uri) {
    const res = await S.CosmosAsync.get(
      `https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${uri}?response-format=json`
    );
    const list = res?.mediaItems?.[0]?.uri;
    if (!list) return [];
    const contents = await S.Platform.PlaylistAPI.getContents(list);
    let songs = (contents?.items || []).filter(
      (t) => t.uri?.startsWith("spotify:track:") && t.uri !== uri && !seen.has(t.uri) && t.isPlayable !== false
    );
    if (songs.length && S.Platform.LibraryAPI?.contains) {
      try {
        const liked = await S.Platform.LibraryAPI.contains(...songs.map((t) => t.uri));
        songs = songs.filter((_, i) => !liked[i]);
      } catch { }
    }
    return songs;
  }

  const genreCache = new Map();
  async function spotifyGenres(artistUri) {
    if (!S.GraphQL?.Request) return [];
    try {
      const def = S.GraphQL.Definitions?.queryArtistOverview ||
        { name: "queryArtistOverview", operation: "query", sha256Hash: GENRE_HASH, value: null };
      const res = await S.GraphQL.Request(def, { uri: artistUri, locale: S.Locale?.getLocale?.() || "", includePrerelease: false });
      return (res?.data?.artistUnion?.profile?.genres?.items || []).map((g) => g.name).filter(Boolean);
    } catch (e) {
      console.warn("[Crate Dig] genres unavailable", e);
      return [];
    }
  }

  let lookups = Promise.resolve();
  function musicBrainzGenres(name) {
    const result = lookups.then(async () => {
      await sleep(1100);
      const query = encodeURIComponent(`artist:"${name.replace(/["\\]/g, " ")}"`);
      const res = await fetch(`https://musicbrainz.org/ws/2/artist?query=${query}&fmt=json&limit=5`);
      if (!res.ok) throw new Error(`MusicBrainz ${res.status}`);
      const found = (await res.json()).artists?.find((a) => a.name.toLowerCase() === name.toLowerCase());
      return (found?.tags || [])
        .filter((t) => t.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 3)
        .map((t) => t.name.toLowerCase());
    });
    lookups = result.catch(() => {});
    return result;
  }

  function genresFor(artist) {
    if (!artist?.uri) return Promise.resolve([]);
    if (!genreCache.has(artist.uri)) {
      genreCache.set(artist.uri, (async () => {
        const own = await spotifyGenres(artist.uri);
        return own.length ? own : musicBrainzGenres(artist.name);
      })().catch((e) => {
        console.warn("[Crate Dig] genres unavailable", e);
        genreCache.delete(artist.uri);
        return [];
      }));
    }
    return genreCache.get(artist.uri);
  }

  function fillGenres() {
    return Promise.all(data.matches.filter((m) => !m.genres?.length).map(async (m) => {
      m.genres = await genresFor(m.artists?.[0]);
    })).then(checkBadges);
  }

  function findNode(node, test) {
    for (const item of node?.items || []) {
      if (test(item)) return item;
      const inner = findNode(item, test);
      if (inner) return inner;
    }
    return null;
  }

  async function ensurePlaylist() {
    const root = S.Platform.RootlistAPI;
    let tree = await root.getContents();
    if (data.playlist && findNode(tree, (i) => i.uri === data.playlist)) return data.playlist;
    const isFolder = (i) => i.type === "folder" && i.name === FOLDER;
    let folder = findNode(tree, isFolder);
    if (!folder && root.createFolder) {
      try {
        await root.createFolder(FOLDER, { before: "start" });
        await sleep(500);
        tree = await root.getContents();
        folder = findNode(tree, isFolder);
      } catch (e) { console.warn("[Crate Dig] couldn't make folder", e); }
    }
    let made;
    try {
      made = await root.createPlaylist(PLAYLIST, folder ? { after: { uri: folder.uri } } : { before: "start" });
    } catch {
      made = await root.createPlaylist(PLAYLIST, { before: "start" });
    }
    data.playlist = typeof made === "string" ? made : made?.uri;
    save();
    await sleep(300);
    return data.playlist;
  }

  let queue = Promise.resolve();
  function keepSong(uri) {
    queue = queue.then(async () => {
      const list = await ensurePlaylist();
      await S.Platform.PlaylistAPI.add(list, [uri], { after: "end" });
    }).catch((e) => {
      console.error("[Crate Dig]", e);
      S.showNotification("Couldn't add that song to the playlist", true);
    });
  }

  function dropSong(uri) {
    queue = queue.then(async () => {
      if (!data.playlist) return;
      const contents = await S.Platform.PlaylistAPI.getContents(data.playlist);
      const found = (contents?.items || []).filter((t) => t.uri === uri).pop();
      if (found) await S.Platform.PlaylistAPI.remove(data.playlist, [{ uri, uid: found.uid }]);
    }).catch((e) => {
      console.error("[Crate Dig]", e);
      S.showNotification("Couldn't remove that song from the playlist", true);
    });
  }

  let overlay = null;
  let deck = [];
  let current = null;
  let before = null;
  let seedUri = null;
  let usedSeeds = new Set();
  let token = 0;
  let busy = false;
  let view = "dig";
  let loading = false;
  let likedArtists = new Set();
  let likedSeeds = [];
  let tasteReady = Promise.resolve();
  let wantNew = false;
  let history = [];

  function rank() {
    const score = (t) => (t.artists || []).reduce((n, a) => n + (data.artists[a.uri] || 0), 0) + Math.random() * 4;
    deck = deck
      .filter((t) => !seen.has(t.uri) && (t.artists || []).every((a) => (data.artists[a.uri] || 0) > -4))
      .map((t) => [score(t), t])
      .sort((a, b) => b[0] - a[0])
      .map((x) => x[1]);
  }

  async function addRadio(seed) {
    if (usedSeeds.has(seed)) return;
    const session = overlay;
    usedSeeds.add(seed);
    const songs = await radio(seed);
    if (overlay !== session) return;
    const have = new Set([current?.uri, ...deck.map((t) => t.uri)]);
    deck.push(...songs.filter((t) => !have.has(t.uri)));
    rank();
  }

  const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

  async function loadTaste() {
    try {
      const res = await S.Platform.LibraryAPI.getTracks({ offset: 0, limit: 1000 });
      const tracks = res?.items || [];
      likedArtists = new Set(tracks.flatMap((t) => (t.artists || []).map((a) => a.uri)));
      likedSeeds = shuffle(tracks.map((t) => t.uri).filter((u) => u?.startsWith("spotify:track:"))).slice(0, 12);
    } catch (e) { console.warn("[Crate Dig] couldn't read Liked Songs", e); }
  }

  const isNew = (t) => (t.artists || []).every((a) => !likedArtists.has(a.uri) && !((data.artists[a.uri] || 0) > 0));

  function draw() {
    if (!deck.length) return null;
    const i = deck.findIndex((t) => isNew(t) === wantNew);
    wantNew = !wantNew;
    return deck.splice(Math.max(i, 0), 1)[0];
  }

  const lowOnEither = () => deck.filter(isNew).length < 4 || deck.filter((t) => !isNew(t)).length < 4;

  async function refill() {
    await tasteReady;
    const session = overlay;
    const unused = (list) => list.filter((u) => !usedSeeds.has(u));
    const kept = data.matches.map((m) => m.uri).reverse();
    const seeds = unused([seedUri, ...unused(kept).slice(0, 2), ...unused(likedSeeds).slice(0, 2)]);
    for (const seed of seeds) {
      if (overlay !== session) return;
      try { await addRadio(seed); } catch (e) { console.warn("[Crate Dig]", e); }
      if (deck.length >= 30 && !lowOnEither()) return;
    }
    const far = shuffle(deck.filter((t) => isNew(t) && !usedSeeds.has(t.uri)))[0];
    if (far && overlay === session) {
      try { await addRadio(far.uri); } catch (e) { console.warn("[Crate Dig]", e); }
    }
  }

  async function preview(track) {
    const mine = ++token;
    await S.Player.playUri(track.uri);
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      if (mine !== token) return;
      if (S.Player.data?.item?.uri === track.uri) {
        S.Player.seek(Math.floor(S.Player.getDuration() * PREVIEW_AT));
        return;
      }
    }
  }

  async function restore() {
    const b = before;
    if (!b?.uri) return S.Player.pause();
    try {
      if (b.context) await S.Player.playUri(b.context, {}, { skipTo: { uri: b.uri, uid: b.uid } });
      else await S.Player.playUri(b.uri);
    } catch {
      await S.Player.playUri(b.uri);
    }
    await sleep(800);
    S.Player.seek(b.position);
    if (b.paused) S.Player.pause();
  }

  function goTo(uri, albumUri) {
    close(false);
    S.Player.playUri(uri);
    const id = albumUri?.split(":")[2];
    if (id) S.Platform.History.push({ pathname: `/album/${id}`, search: `?highlight=${uri}` });
  }

  function goToArtist(uri) {
    const id = uri?.split(":")[2];
    if (!id) return;
    close(true);
    S.Platform.History.push(`/artist/${id}`);
  }

  function spotlight(artist) {
    const panel = $(".cd-panel");
    if (!panel) return;
    $(".cd-spot")?.remove();
    const box = el("div", "cd-spot");
    const text = el("div");
    text.append(el("div", "", artist.name), el("div", "cd-sub", `You've kept ${ARTIST_AT} of their songs`));
    box.append(text, button("cd-btn cd-main", "See artist", () => goToArtist(artist.uri)), button("cd-btn", "Later", () => box.remove()));
    panel.insertBefore(box, $(".cd-body"));
  }
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(cls, text, onClick) {
    const node = el("button", cls, text);
    node.onclick = onClick;
    return node;
  }
  const $ = (sel) => overlay?.querySelector(sel);

  const CSS = `
    .cd-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.2);backdrop-filter:blur(6px);color:var(--spice-text,#fff);font-family:var(--encore-body-font-stack,inherit)}
    .cd-panel{width:min(420px,94vw);height:min(680px,92vh);display:flex;flex-direction:column;padding:18px 20px;border-radius:18px;background:rgba(var(--spice-rgb-main,18,18,18),.4);backdrop-filter:blur(28px) saturate(1.5);border:1px solid rgba(var(--spice-rgb-text,255,255,255),.12);box-shadow:0 20px 60px rgba(0,0,0,.4)}
    .cd-overlay button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
    .cd-nav{display:flex;gap:16px;align-items:center;font-size:14px}
    .cd-nav button{padding:4px 0;color:var(--spice-subtext,#aaa);border-bottom:2px solid transparent}
    .cd-nav button.on{color:var(--spice-text,#fff);border-color:var(--spice-button,#1db954)}
    .cd-nav .cd-x{margin-left:auto}
    .cd-body{flex:1;min-height:0;display:flex;flex-direction:column;margin-top:14px}
    .cd-card{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;cursor:grab;touch-action:none;user-select:none}
    .cd-art{width:100%;max-height:calc(100% - 70px);object-fit:contain;pointer-events:none;border-radius:10px}
    .cd-title{font-size:22px;font-weight:700;margin-top:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .cd-sub{color:var(--spice-subtext,#aaa);font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .cd-row{display:flex;gap:10px;margin-top:14px}
    .cd-overlay .cd-btn{flex:1;padding:12px;border-radius:10px;background:rgba(var(--spice-rgb-text,255,255,255),.08);border:1px solid rgba(var(--spice-rgb-text,255,255,255),.1)}
    .cd-overlay .cd-btn:hover{background:rgba(var(--spice-rgb-text,255,255,255),.16)}
    .cd-overlay .cd-main{background:var(--spice-button,#1db954);color:var(--spice-main,#000);font-weight:700}
    .cd-list{flex:1;overflow-y:auto}
    .cd-overlay .cd-item{display:flex;gap:12px;align-items:center;width:100%;text-align:left;padding:8px 0;border-bottom:1px solid rgba(var(--spice-rgb-text,255,255,255),.08)}
    .cd-item img{width:44px;height:44px;border-radius:6px}
    .cd-item div{min-width:0}
    .cd-item.locked{opacity:.4}
    .cd-spot{display:flex;gap:8px;align-items:center;margin-top:12px;padding:10px 12px;border-radius:10px;background:rgba(var(--spice-rgb-text,255,255,255),.1);border:1px solid var(--spice-button,#1db954)}
    .cd-spot>div{flex:1;min-width:0}
    .cd-overlay .cd-spot .cd-btn{flex:none;padding:8px 12px}
    .cd-overlay .cd-btn:disabled{opacity:.35;cursor:default}
    .cd-row+.cd-row{margin-top:8px}
    .cd-canvas{width:100%;flex:1;min-height:0;object-fit:contain}`;

  function show(name) {
    if (!overlay) return;
    view = name;
    overlay.querySelectorAll(".cd-nav [data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === name));
    const body = $(".cd-body");
    body.replaceChildren();
    if (name === "dig") digView(body);
    else if (name === "finds") findsView(body);
    else if (name === "badges") badgesView(body);
    else shareView(body);
  }

  function digView(body) {
    const card = el("div", "cd-card");
    const art = el("img", "cd-art");
    art.draggable = false;
    art.alt = "";
    card.append(art, el("div", "cd-title"), el("div", "cd-sub"));
    const row = el("div", "cd-row");
    row.append(
      button("cd-btn", "Pass", () => swipe(false)),
      button("cd-btn cd-main", "Keep", () => swipe(true))
    );
    const extra = el("div", "cd-row");
    extra.append(
      button("cd-btn cd-back", "Go back", goBack),
      button("cd-btn cd-pause", S.Player.isPlaying() ? "Pause" : "Play", togglePause),
      button("cd-btn", "Go to song", () => current && goTo(current.uri, current.album?.uri))
    );
    body.append(card, row, extra);

    let startX = null;
    let dx = 0;
    card.onpointerdown = (e) => {
      if (!current || busy) return;
      startX = e.clientX;
      dx = 0;
      card.style.transition = "none";
      card.setPointerCapture(e.pointerId);
    };
    card.onpointermove = (e) => {
      if (startX === null) return;
      dx = e.clientX - startX;
      card.style.transform = `translateX(${dx}px) rotate(${dx / 25}deg)`;
    };
    card.onpointerup = card.onpointercancel = () => {
      if (startX === null) return;
      startX = null;
      if (Math.abs(dx) > 100) return swipe(dx > 0);
      card.style.transition = "transform .2s";
      card.style.transform = "";
    };
    paint();
  }

  function paint(message) {
    const card = $(".cd-card");
    if (!card) return;
    card.style.transition = "none";
    card.style.transform = "";
    card.style.opacity = "1";
    const back = $(".cd-back");
    back.disabled = !history.length;
    const art = $(".cd-art");
    art.style.display = current && !message ? "block" : "none";
    if (current) art.src = imageUrl(current);
    $(".cd-title").textContent = message || current?.name || "Looking through the crates";
    $(".cd-card .cd-sub").textContent = message || !current ? "" : `${(current.artists || []).map((a) => a.name).join(", ")} · ${isNew(current) ? "new to you" : "your kind of thing"}`;
  }

  async function next() {
    const session = overlay;
    if (!session || loading) return;
    current = null;
    paint();
    if (!deck.length) {
      loading = true;
      await refill();
      if (overlay !== session) return;
      loading = false;
    } else if (deck.length < 6 || lowOnEither()) refill().catch(() => { });
    if (overlay !== session || current) return;
    current = draw();
    if (!current) return paint("Nothing new. Play another song and reopen.");
    paint();
    setPauseLabel(true);
    if (view === "dig") preview(current).catch((e) => console.error("[Crate Dig]", e));
  }

  async function swipe(right) {
    if (!current || busy || view !== "dig") return;
    busy = true;
    const track = current;
    const session = overlay;
    history.push({
      track,
      right,
      streakR: data.streakR,
      streakL: data.streakL,
      night: data.night,
      scores: (track.artists || []).map((a) => [a.uri, data.artists[a.uri]]),
    });
    seen.add(track.uri);
    data.swipes++;
    data.streakR = right ? data.streakR + 1 : 0;
    data.streakL = right ? 0 : data.streakL + 1;
    if (new Date().getHours() < 5) data.night = true;
    const wasNew = isNew(track);
    for (const a of track.artists || []) data.artists[a.uri] = (data.artists[a.uri] || 0) + (right ? 2 : -1);

    if (right) {
      data.rights++;
      const match = {
        uri: track.uri,
        name: track.name,
        album: track.album?.uri,
        art: imageUrl(track),
        artists: (track.artists || []).map((a) => ({ uri: a.uri, name: a.name })),
        genres: [],
        wasNew,
      };
      data.matches.push(match);
      const counts = countArtists(data);
      const regular = match.artists.find((a) => counts[a.uri]?.n === ARTIST_AT);
      if (regular) spotlight(regular);
      keepSong(track.uri);
      genresFor(match.artists[0]).then((g) => { match.genres = g; checkBadges(); });
      addRadio(track.uri).catch((e) => console.warn("[Crate Dig]", e));
    }
    checkBadges();
    rank();

    const card = $(".cd-card");
    card.style.transition = "transform .22s, opacity .22s";
    card.style.transform = `translateX(${right ? 420 : -420}px) rotate(${right ? 18 : -18}deg)`;
    card.style.opacity = "0";
    await sleep(220);
    busy = false;
    if (overlay === session) next();
  }

  function goBack() {
    if (busy || loading || view !== "dig" || !history.length) return;
    const { track, right, streakR, streakL, night, scores } = history.pop();
    seen.delete(track.uri);
    data.swipes--;
    Object.assign(data, { streakR, streakL, night });
    for (const [uri, score] of scores) {
      if (score === undefined) delete data.artists[uri];
      else data.artists[uri] = score;
    }
    if (right) {
      data.rights--;
      const i = data.matches.map((m) => m.uri).lastIndexOf(track.uri);
      if (i >= 0) data.matches.splice(i, 1);
      dropSong(track.uri);
      $(".cd-spot")?.remove();
    }
    if (current) deck.unshift(current);
    current = track;
    save();
    paint();
    preview(current).catch((e) => console.error("[Crate Dig]", e));
  }

  function setPauseLabel(playing) {
    const b = $(".cd-pause");
    if (b) b.textContent = playing ? "Pause" : "Play";
  }

  function togglePause() {
    if (!current || view !== "dig") return;
    const playing = S.Player.isPlaying();
    if (playing) S.Player.pause();
    else S.Player.play();
    setPauseLabel(!playing);
  }

  function item(art, title, sub, onClick, cls = "") {
    const node = button(`cd-item ${cls}`, undefined, onClick);
    if (art) {
      const img = el("img");
      img.src = art;
      img.alt = "";
      node.append(img);
    }
    const text = el("div");
    text.append(el("div", "", title), el("div", "cd-sub", sub));
    node.append(text);
    return node;
  }

  function findsView(body) {
    const list = el("div", "cd-list");
    if (!data.matches.length) list.append(el("p", "cd-sub", "Songs you keep show up here."));
    const regulars = Object.entries(countArtists(data)).filter(([, a]) => a.n >= ARTIST_AT).sort((a, b) => b[1].n - a[1].n);
    for (const [uri, a] of regulars) list.append(item(null, a.name, `Artist · ${a.n} songs kept`, () => goToArtist(uri)));
    for (const m of [...data.matches].reverse()) {
      list.append(item(m.art, m.name, m.artists.map((a) => a.name).join(", "), () => goTo(m.uri, m.album)));
    }
    body.append(list);
  }

  function badgesView(body) {
    const list = el("div", "cd-list");
    const got = BADGES.filter(([id]) => data.badges[id]).length;
    list.append(el("p", "cd-sub", `${got} of ${BADGES.length} unlocked · ${data.swipes} swipes · ${genreCount(data)} genres`));
    for (const [id, name, how] of BADGES) {
      list.append(item(null, name, how, null, data.badges[id] ? "" : "locked"));
    }
    body.append(list);
  }

  const loadImage = (src) => new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

  async function getProfile() {
    let name = "";
    let images = [];
    try {
      const user = await S.Platform.UserAPI.getUser();
      name = user?.displayName || "";
      images = user?.images || [];
    } catch {}
    if (!name || !images.length) {
      try {
        const me = await S.CosmosAsync.get("https://api.spotify.com/v1/me");
        name = name || me?.display_name || "";
        if (!images.length) images = me?.images || [];
      } catch {}
    }
    const url = (images[images.length - 1]?.url || "").replace("spotify:image:", "https://i.scdn.co/image/");
    return { name, photo: url ? await loadImage(url) : null };
  }

  async function drawCard(canvas) {
    const css = getComputedStyle(document.documentElement);
    const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    const text = color("--spice-text", "#ffffff");
    const sub = color("--spice-subtext", "#b3b3b3");
    const accent = color("--spice-button", "#1db954");
    const font = getComputedStyle(document.body).fontFamily;
    const heading = `color-mix(in srgb, ${accent} 45%, ${text})`;

    const top = Object.entries(countArtists(data)).sort((a, b) => b[1].n - a[1].n)[0];
    const favorite = top && { uri: top[0], name: top[1].name, n: top[1].n };
    const favoriteSong = favorite && [...data.matches].reverse().find((m) => m.artists.some((a) => a.uri === favorite.uri));
    const cover = favoriteSong ? await loadImage(favoriteSong.art) : null;
    const profile = await getProfile();

    canvas.width = 1080;
    canvas.height = 1350;
    const c = canvas.getContext("2d");
    c.fillStyle = color("--spice-main", "#121212");
    c.fillRect(0, 0, 1080, 1350);
    if (cover) {
      c.save();
      c.globalAlpha = 0.45;
      c.filter = "blur(70px)";
      c.drawImage(cover, -150, -100, 1380, 1550);
      c.restore();
    }
    const write = (str, x, y, size, fill, weight = 400, max = 940, align = "left") => {
      c.font = `${weight} ${size}px ${font}`;
      c.fillStyle = fill;
      c.textAlign = align;
      let s = String(str);
      while (s.length > 1 && c.measureText(s).width > max) s = s.slice(0, -2) + "…";
      c.fillText(s, x, y);
    };

    write("Crate Dig", 1010, 1295, 30, sub, 700, 300, "right");

    write("My Crate Dig", 70, 120, 64, text, 700, 500);

    if (profile.name || profile.photo) {
      c.save();
      c.beginPath();
      c.arc(962, 108, 48, 0, Math.PI * 2);
      c.clip();
      if (profile.photo) {
        const side = Math.min(profile.photo.width, profile.photo.height);
        c.drawImage(profile.photo, (profile.photo.width - side) / 2, (profile.photo.height - side) / 2, side, side, 914, 60, 96, 96);
      } else {
        c.fillStyle = accent;
        c.fillRect(914, 60, 96, 96);
        write(profile.name.charAt(0).toUpperCase(), 962, 124, 46, text, 700, 96, "center");
      }
      c.restore();
      write(profile.name, 894, 119, 32, text, 700, 290, "right");
    }
    const rate = data.swipes ? Math.round((data.rights / data.swipes) * 100) : 0;
    write(`Kept ${data.rights} of ${data.swipes} songs (${rate}%)`, 70, 175, 32, sub);

    if (cover) c.drawImage(cover, 70, 220, 420, 420);
    write("Favorite artist", 530, 370, 28, heading, 700, 480);
    write(favorite?.name || "Nobody yet", 530, 440, 56, text, 700, 480);
    write("based on us :)", 530, 484, 22, sub, 400, 480);
    if (favorite) write(`${favorite.n} ${favorite.n === 1 ? "song" : "songs"} kept`, 530, 550, 28, text, 400, 480);

    const bar = (label, share, y) => {
      write(label, 70, y, 28, text, 400, 700);
      write(`${Math.round(share * 100)}%`, 1010, y, 28, sub, 400, 120, "right");
      c.save();
      c.globalAlpha = 0.15;
      c.fillStyle = text;
      c.fillRect(70, y + 16, 940, 10);
      c.restore();
      c.fillStyle = accent;
      c.fillRect(70, y + 16, 940 * share, 10);
    };
    write("Taste breakdown", 70, 720, 28, heading, 700);

    const genres = {};
    data.matches.flatMap((m) => m.genres || []).forEach((g) => (genres[g] = (genres[g] || 0) + 1));
    const total = Object.values(genres).reduce((a, b) => a + b, 0);
    const best = Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (!best.length) write("No genre info yet", 70, 780, 28, sub);
    best.forEach(([g, n], i) => bar(g, n / total, 780 + i * 70));

    const tracked = data.matches.filter((m) => m.wasNew !== undefined);
    if (tracked.length) bar("New artists", tracked.filter((m) => m.wasNew).length / tracked.length, 1150);

    const badges = BADGES.filter(([id]) => data.badges[id]).map((b) => b[1]);
    if (badges.length) write(`Badges: ${badges.slice(-3).join(", ")}`, 70, 1245, 28, text);
  }

  function shareView(body) {
    const canvas = el("canvas", "cd-canvas");
    const toBlob = () => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
    const row = el("div", "cd-row");
    row.append(
      button("cd-btn cd-main", "Copy image", async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": toBlob() })]);
          S.showNotification("Image copied");
        } catch { S.showNotification("Couldn't copy. Try Save.", true); }
      }),
      button("cd-btn", "Save", async () => {
        try {
          const a = el("a");
          a.href = URL.createObjectURL(await toBlob());
          a.download = "crate-dig.png";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        } catch { S.showNotification("Couldn't save the image", true); }
      }),
      button("cd-btn", "Playlist link", async () => {
        const id = data.playlist?.split(":")[2];
        if (!id) return S.showNotification("Keep a song first");
        try {
          await S.Platform.ClipboardAPI.copy(`https://open.spotify.com/playlist/${id}`);
          S.showNotification("Link copied");
        } catch { S.showNotification("Couldn't copy the link", true); }
      })
    );
    body.append(canvas, row);
    drawCard(canvas)
      .then(fillGenres)
      .then(() => canvas.isConnected && drawCard(canvas))
      .catch((e) => console.error("[Crate Dig]", e));
  }

  function onKey(e) {
    if (e.key === "Escape") close(true);
    else if (view === "dig" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      if (!e.repeat) swipe(e.key === "ArrowRight");
    } else if (view === "dig" && (e.key === " " || e.key === "Backspace")) {
      document.activeElement?.blur();
      if (!e.repeat) (e.key === " " ? togglePause : goBack)();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function close(putBack) {
    if (!overlay) return;
    token++;
    overlay.remove();
    overlay = null;
    current = null;
    deck = [];
    busy = false;
    loading = false;
    save();
    document.removeEventListener("keydown", onKey, true);
    if (putBack) restore().catch((e) => console.error("[Crate Dig]", e));
  }

  function open() {
    if (overlay) return close(true);
    const player = S.Player.data;
    const playing = player?.item;
    const last = data.matches[data.matches.length - 1]?.uri;
    seedUri = playing?.uri?.startsWith("spotify:track:") ? playing.uri : last;
    if (!seedUri) return S.showNotification("Play a song first, then open Crate Dig");
    before = {
      uri: playing?.uri,
      uid: playing?.uid,
      context: player?.context?.uri,
      position: S.Player.getProgress(),
      paused: !S.Player.isPlaying(),
    };
    usedSeeds = new Set();
    wantNew = false;
    history = [];
    tasteReady = loadTaste();

    overlay = el("div", "cd-overlay");
    const panel = el("div", "cd-panel");
    const nav = el("div", "cd-nav");
    for (const [id, label] of [["dig", "Dig"], ["finds", "Finds"], ["badges", "Badges"], ["share", "Share"]]) {
      const tab = button("", label, () => {
        show(id);
        if (id === "dig") {
          if (!current) next();
          else if (S.Player.data?.item?.uri !== current.uri) preview(current).catch(() => { });
        }
      });
      tab.dataset.view = id;
      nav.append(tab);
    }
    nav.append(button("cd-x", "Close", () => close(true)));
    panel.append(nav, el("div", "cd-body"));
    overlay.append(el("style", "", CSS), panel);
    document.body.append(overlay);
    document.addEventListener("keydown", onKey, true);
    show("dig");
    next();
  }

  const icon = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="2"/></svg>';
  (async () => {
    let id = null;
    for (let i = 0; i < 20 && !id; i++) {
      id = await accountId();
      if (!id) await sleep(500);
    }
    load(id);
    new S.Topbar.Button("Crate Dig", icon, open);
  })();
})();
