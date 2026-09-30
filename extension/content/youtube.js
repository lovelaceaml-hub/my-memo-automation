// Runs on YouTube. Only acts in a tab the Online Mission autopilot opened for a video item:
// clicks Like (never Unlike: an already-liked video is left alone), reports back, and the
// background worker closes the tab. Every other YouTube tab is left untouched.

(async () => {
  let r = null;
  try {
    r = await chrome.runtime.sendMessage({ type: 'yt:hello' });
  } catch (_) {
    return;
  }
  if (!r || !r.like) return;

  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const findLike = () => {
    const sels = [
      'like-button-view-model button',
      'button[aria-label^="like this video" i]',
      'button[aria-label="I like this" i]',
    ];
    for (const s of sels) {
      const b = [...document.querySelectorAll(s)].find((x) => x.offsetParent !== null);
      if (b) return b;
    }
    return null;
  };

  let btn = null;
  const end = Date.now() + 25000;
  while (!btn && Date.now() < end) {
    btn = findLike();
    if (!btn) await sleep(500);
  }

  let result = 'no Like button found';
  if (btn) {
    if (btn.getAttribute('aria-pressed') === 'true') {
      result = 'already liked';
    } else {
      btn.click();
      await sleep(1500);
      result = btn.getAttribute('aria-pressed') === 'true' ? 'liked' : 'Like clicked';
    }
  }
  chrome.runtime.sendMessage({ type: 'yt:done', result }).catch(() => {});
})();
