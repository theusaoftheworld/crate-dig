// NAME: Crate Dig (auto update)
// DESCRIPTION: Loads the newest Crate Dig from GitHub each time Spotify starts.
// AUTHOR: theusaoftheworld

(async function crateDigLoader() {
  if (!window.Spicetify?.LocalStorage) {
    setTimeout(crateDigLoader, 300);
    return;
  }

  const URL = "https://raw.githubusercontent.com/theusaoftheworld/crate-dig/main/crateDig.js";
  const CACHE = "cratedig:code";
  let code = null;

  try {
    const res = await fetch(URL, { cache: "no-cache", signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const text = await res.text();
    if (!text.startsWith("// NAME: Crate Dig")) throw new Error("unexpected file");
    new Function(text);
    code = text;
    try { Spicetify.LocalStorage.set(CACHE, code); } catch {}
  } catch (e) {
    console.warn("[Crate Dig] update check failed, using saved copy", e);
    code = Spicetify.LocalStorage.get(CACHE);
  }

  if (!code) {
    Spicetify.showNotification?.("Couldn't download Crate Dig. Check your connection and restart Spotify.", true);
    return;
  }
  const script = document.createElement("script");
  script.textContent = code;
  document.body.append(script);
})();
