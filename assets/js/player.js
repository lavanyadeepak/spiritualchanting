(() => {
  const $ = id => document.getElementById(id);
  const LIST_KEY = 'chantingUtility_playlist', AUTO_KEY = 'chantingUtility_autostart';
  const FALLBACK = 'chants/error/error_fallback.mp3';
  const audio = new Audio();
  audio.volume = 0.7;
  let chants = [], playlist = [], category = 'All';
  let current = null, queueAt = -1, done = 0, failed = false;

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const same = (a, b) => a && b && a.chantname === b.chantname && a.category === b.category;
  const note = text => { $('note').textContent = text; };
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const valid = data => Array.isArray(data) && data.every(c => c && typeof c.chantname === 'string' && typeof c.chanturl === 'string');

  function setChants(data) {
    if (!valid(data)) throw new Error('Expected a list of chants with chantname and chanturl.');
    chants = data.map(c => ({ ...c, category: c.category || 'General' }))
      .sort((a, b) => a.category.localeCompare(b.category) || a.chantname.localeCompare(b.chantname, undefined, { numeric: true }));
    category = 'All';
    $('search').placeholder = `Search ${chants.length} chants`;
    renderChips();
    renderList();
  }
  const visible = () => {
    const q = $('search').value.trim().toLowerCase();
    return chants.filter(c => (category === 'All' || c.category === category)
      && `${c.chantname} ${c.category} ${c.textualOrigin || ''}`.toLowerCase().includes(q));
  };
  function renderChips() {
    const names = ['All', ...new Set(chants.map(c => c.category))];
    $('chips').replaceChildren(...names.map(name => {
      const b = el('button', { textContent: name, onclick: () => { category = name; renderChips(); renderList(); } });
      b.setAttribute('aria-pressed', name === category);
      return b;
    }));
  }
  function renderList() {
    const rows = visible().map(c => el('li', { className: same(c, current) ? 'on' : '' },
      el('button', { className: 'pick', onclick: () => { queueAt = -1; start(c); } },
        el('span', { textContent: c.chantname }),
        el('small', { textContent: c.textualOrigin || c.category })),
      el('button', { textContent: '+', ariaLabel: `Add ${c.chantname} to playlist`, onclick: () => add(c) })));
    $('list').replaceChildren(...(rows.length ? rows : [el('li', { textContent: 'No chants match. Try another name or choose All.' })]));
  }

  // How many times the current chant should play before moving on
  function target() {
    const own = queueAt >= 0 ? playlist[queueAt]?.repeatCount : 0;
    if (own > 1) return own;
    return $('mode').value === 'n' ? Math.min(108, Math.max(1, Number($('times').value) || 1)) : 1;
  }
  function drawMala() {
    const n = target(), lit = current ? done : 0;
    const circle = (cx, cy, r, extra) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${extra}/>`;
    let svg = '';
    if (n > 1 && n <= 27) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI - Math.PI / 2;
        svg += circle(48 + 43 * Math.cos(a), 48 + 43 * Math.sin(a), n > 18 ? 3.5 : 5, `fill="${i < lit ? '#E4BC5A' : '#3F6B66'}"`);
      }
    } else {
      const length = 2 * Math.PI * 43;
      svg = circle(48, 48, 43, 'fill="none" stroke="#3F6B66" stroke-width="6"');
      if (n > 1) svg += circle(48, 48, 43, `fill="none" stroke="#E4BC5A" stroke-width="6" stroke-dasharray="${length * lit / n} ${length}" transform="rotate(-90 48 48)"`);
    }
    $('mala').innerHTML = svg; // numbers only, no chant data
    $('count').textContent = n > 1 ? `${lit} of ${n}` : '';
  }
  const resume = () => audio.play().catch(e => { if (e.name === 'NotAllowedError') note('Press play to start. The browser blocked autoplay.'); });
  function start(chant) {
    current = chant; done = 0; failed = false;
    note('');
    $('title').textContent = chant.chantname;
    audio.src = chant.chanturl;
    resume();
    drawMala();
    renderList();
    renderPlaylist();
  }
  function stop() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    current = null; queueAt = -1; done = 0;
    $('title').textContent = 'Choose a chant';
    $('now').textContent = $('total').textContent = '0:00';
    $('seek').value = 0;
    drawMala(); renderList(); renderPlaylist();
  }
  function playQueued(i) {
    const item = playlist[i];
    if (!item) return stop();
    queueAt = i;
    // Prefer the URL from the loaded data, so a playlist saved on dev works on prod
    start(chants.find(c => same(c, item)) || item);
  }
  function step(by) {
    const loop = $('mode').value === 'all';
    if (queueAt >= 0) {
      let i = queueAt + by;
      if (loop) i = (i + playlist.length) % playlist.length;
      return playQueued(i);
    }
    const shown = visible();
    let i = shown.findIndex(c => same(c, current)) + by;
    if (loop) i = (i + shown.length) % shown.length;
    if (shown[i]) start(shown[i]); else stop();
  }
  audio.onended = () => {
    const mode = $('mode').value;
    if (failed) return queueAt >= 0 || mode === 'all' ? step(1) : stop();
    done++;
    drawMala();
    if (mode === 'one' || done < target()) {
      if (done >= target()) done = 0;
      return resume();
    }
    if (queueAt >= 0 || mode === 'all' || !$('stopAfter').checked) step(1);
  };
  audio.onerror = () => {
    if (!current) return;
    if (failed) return stop();
    failed = true;
    note(`Could not load ${current.chantname}. Playing the fallback message.`);
    audio.src = FALLBACK;
    resume();
  };
  const clock = s => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
  audio.ontimeupdate = () => {
    $('now').textContent = clock(audio.currentTime);
    $('total').textContent = clock(audio.duration);
    if (audio.duration) $('seek').value = 1000 * audio.currentTime / audio.duration;
  };
  audio.onplay = audio.onpause = () => {
    $('play').textContent = audio.paused ? '▶\uFE0E' : '⏸\uFE0E';
    $('play').ariaLabel = audio.paused ? 'Play' : 'Pause';
  };

  function savePlaylist() {
    write(LIST_KEY, JSON.stringify(playlist));
    $('badge').textContent = playlist.length;
    renderPlaylist();
  }
  function add(chant) {
    const answer = prompt('How many times to repeat this chant?', '1');
    if (answer === null) return;
    playlist.push({ ...chant, repeatCount: Math.min(108, Math.max(1, parseInt(answer, 10) || 1)) });
    savePlaylist();
    note(`Added ${chant.chantname} to the playlist.`);
  }
  function move(i, by) {
    const j = i + by;
    if (j < 0 || j >= playlist.length) return;
    [playlist[i], playlist[j]] = [playlist[j], playlist[i]];
    if (queueAt === i) queueAt = j; else if (queueAt === j) queueAt = i;
    savePlaylist();
  }
  function remove(i) {
    playlist.splice(i, 1);
    if (i < queueAt) queueAt--; else if (i === queueAt) queueAt = -1;
    savePlaylist();
  }
  function renderPlaylist() {
    const button = (textContent, ariaLabel, onclick) => el('button', { textContent, ariaLabel, onclick });
    $('items').replaceChildren(...playlist.map((item, i) => el('li', { className: i === queueAt ? 'on' : '' },
      `${item.chantname} (${item.category})${item.repeatCount > 1 ? ` ×${item.repeatCount}` : ''} `,
      button('▶\uFE0E', 'Play', () => playQueued(i)), button('↑', 'Move up', () => move(i, -1)),
      button('↓', 'Move down', () => move(i, 1)), button('×', 'Remove', () => remove(i)))));
  }

  async function readJson(input, use) {
    const file = input.files[0];
    if (!file) return;
    try { use(JSON.parse((await file.text()).replace(/^\uFEFF/, ''))); }
    catch (e) { alert(`Could not load ${file.name}: ${e.message}`); }
    input.value = '';
  }

  $('search').oninput = renderList;
  $('play').onclick = () => !current ? (visible()[0] && start(visible()[0])) : audio.paused ? resume() : audio.pause();
  $('prev').onclick = () => current && step(-1);
  $('next').onclick = () => current && step(1);
  $('stop').onclick = stop;
  $('seek').oninput = e => { if (audio.duration) audio.currentTime = audio.duration * e.target.value / 1000; };
  $('volume').oninput = e => { audio.volume = e.target.value; };
  $('mode').onchange = () => { $('times').hidden = $('mode').value !== 'n'; drawMala(); };
  $('times').oninput = drawMala;
  $('openList').onclick = () => { renderPlaylist(); $('listDialog').showModal(); };
  $('close').onclick = () => $('listDialog').close();
  $('playList').onclick = () => { if (playlist.length) { $('listDialog').close(); playQueued(0); } };
  $('clear').onclick = () => { if (confirm('Clear the whole playlist?')) { if (queueAt >= 0) stop(); playlist = []; savePlaylist(); } };
  $('autostart').onchange = e => write(AUTO_KEY, e.target.checked);
  $('save').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(playlist)], { type: 'application/json' }));
    el('a', { href: url, download: 'my_chant_playlist.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('load').onclick = () => $('listFile').click();
  $('listFile').onchange = e => readJson(e.target, data => {
    if (!valid(data)) throw new Error('This is not a playlist file.');
    stop(); playlist = data; savePlaylist();
  });
  $('chantFile').onchange = e => readJson(e.target, data => { stop(); setChants(data); note(`Loaded ${chants.length} chants.`); });

  async function init() {
    try { const saved = JSON.parse(read(LIST_KEY)); if (valid(saved)) playlist = saved; } catch {}
    $('badge').textContent = playlist.length;
    $('autostart').checked = read(AUTO_KEY) === 'true';
    const source = new URLSearchParams(location.search).get('src');
    const builtIn = typeof chantsData === 'undefined' ? [] : chantsData;
    try {
      if (source) {
        const response = await fetch(source);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        setChants(await response.json());
      } else setChants(builtIn);
    } catch (e) {
      setChants(builtIn);
      note(`Could not load ${source}: ${e.message}. Showing the built-in list.`);
    }
    drawMala();
    if ($('autostart').checked && playlist.length) playQueued(0);
  }
  init();
})();
