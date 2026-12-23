/**
 * The AHM3NIX intro on the loading screen, after the AHM3NIX-MATRIX website:
 * green matrix rain on `.loader-rain`, the coin leaning toward the pointer,
 * and the wordmark decrypting from scrambled glyphs.
 *
 * Loaded as its own module before src/main.js so it starts while the app is
 * still loading. Everything stops once the loading screen has faded. It plays in
 * full under reduced motion too, by the owner's choice; a click or Esc skips it.
 */

const GLYPHS =
  'アカサタナハマヤラワガザダバパイキシチニヒミリギジビピウクスツヌフムユルグズブプ0123456789:.=*+-<>¦｜'.split(
    '',
  );
const SCRAMBLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*<>/'.split('');
const FONT_PX = 18;
// Light on the machine: 20 frames a second, no glow on the glyphs.
const FRAME_MS = 1000 / 20;
/** The loading screen's fade-out (src/ui/styles/controls.css). */
const FADE_MS = 800;

const pick = (list) => list[(Math.random() * list.length) | 0];

/** Whether the loading screen is gone (hidden, or removed from the page). */
const gone = (screen) =>
  !screen.isConnected || screen.classList.contains('hidden');

/**
 * Fill the screen with rain already under way: each column a fading streak
 * of glyphs. Returns the row each column's drop has reached.
 */
function seedRain(context, width, height) {
  const rows = Math.ceil(height / FONT_PX);
  return Array.from({ length: Math.ceil(width / FONT_PX) }, (_, i) => {
    const head = (Math.random() * rows * 1.4) | 0;
    const length = 6 + ((Math.random() * 22) | 0);
    for (let k = 0; k < length; k += 1) {
      const row = head - k;
      if (row < 0 || row >= rows) continue;
      const fade = 1 - k / length;
      context.fillStyle =
        k === 0 ? '#e6fff0' : `rgba(54, 235, 140, ${(0.75 * fade).toFixed(2)})`;
      context.fillText(pick(GLYPHS), i * FONT_PX, row * FONT_PX);
    }
    return head + 1;
  });
}

function startRain(screen, canvas) {
  const context = canvas.getContext('2d');
  if (!context) return;
  let columns = [];
  const resize = () => {
    canvas.width = screen.clientWidth;
    canvas.height = screen.clientHeight;
    // Sizing a canvas resets its text settings.
    context.font = `${FONT_PX}px "Courier New", monospace`;
    context.textBaseline = 'top';
    columns = seedRain(context, canvas.width, canvas.height);
  };
  resize();
  window.addEventListener('resize', resize);

  let last = 0;
  let hiddenAt = 0;
  const draw = (now) => {
    // Keep falling through the fade-out, then free the canvas memory.
    if (gone(screen)) {
      hiddenAt ||= now;
      if (!screen.isConnected || now - hiddenAt > FADE_MS) {
        window.removeEventListener('resize', resize);
        canvas.width = 0;
        canvas.height = 0;
        return;
      }
    }
    requestAnimationFrame(draw);
    if (now - last < FRAME_MS) return;
    last = now;
    // A translucent wash leaves the fading tails behind each drop.
    context.fillStyle = 'rgba(4, 5, 4, 0.09)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < columns.length; i += 1) {
      const y = columns[i] * FONT_PX;
      const lead = Math.random() > 0.9;
      context.fillStyle = lead ? '#e6fff0' : 'rgba(54, 235, 140, 0.8)';
      context.fillText(pick(GLYPHS), i * FONT_PX, y);
      if (y > canvas.height && Math.random() > 0.975) columns[i] = 0;
      columns[i] += 1;
    }
  };
  requestAnimationFrame(draw);
}

/**
 * A click or Esc ends the intro's hold (`introHoldMs`, src/app/openingIntro.js).
 * The app may still be loading: the mark on the screen tells it when it is up.
 */
function listenForSkip(screen) {
  const stop = () => {
    window.removeEventListener('pointerdown', skip);
    window.removeEventListener('keydown', onKey);
  };
  const skip = () => {
    stop();
    if (gone(screen)) return;
    screen.dataset.introSkipped = '';
    screen.dispatchEvent(new Event('introskip'));
  };
  const onKey = (event) => {
    if (event.key === 'Escape') skip();
  };
  window.addEventListener('pointerdown', skip, { passive: true });
  window.addEventListener('keydown', onKey);
}

function startTilt(screen, coin) {
  const onMove = (event) => {
    if (gone(screen)) {
      window.removeEventListener('pointermove', onMove);
      return;
    }
    const x = event.clientX / window.innerWidth - 0.5;
    const y = event.clientY / window.innerHeight - 0.5;
    coin.style.setProperty('--tilt-x', x.toFixed(3));
    coin.style.setProperty('--tilt-y', y.toFixed(3));
  };
  window.addEventListener('pointermove', onMove, { passive: true });
}

/** Scrambled glyphs that lock, left to right, into the wordmark's letters. */
function decrypt(heading) {
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  const parts = [];
  while (walker.nextNode()) {
    parts.push({
      node: walker.currentNode,
      text: walker.currentNode.nodeValue,
    });
  }
  const total = parts.reduce((sum, part) => sum + part.text.length, 0);
  if (!total) return;
  const start = performance.now();
  const duration = 1300;
  const step = (now) => {
    const locked = Math.floor(((now - start) / duration) * total);
    let index = 0;
    for (const part of parts) {
      part.node.nodeValue = [...part.text]
        .map((letter) => {
          const shown = index < locked || letter.trim() === '';
          index += 1;
          return shown ? letter : pick(SCRAMBLE);
        })
        .join('');
    }
    if (locked < total) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function start() {
  const screen = document.getElementById('loading-screen');
  if (!screen || gone(screen)) return;
  const canvas = screen.querySelector('.loader-rain');
  if (canvas) startRain(screen, canvas);
  listenForSkip(screen);
  const coin = screen.querySelector('.loader-coin');
  if (coin) startTilt(screen, coin);
  const heading = screen.querySelector('.loader-content h2');
  if (heading) decrypt(heading);
}

start();
