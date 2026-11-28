// The interface: sunstone pips, the lean dial with its red line, the hotbar,
// transient toasts and the end screen. All of it is DOM over the canvas, which
// keeps the type crisp and the game code free of text drawing.

import { BALANCE, GOAL } from './config.js';
import { BLOCKS, drawBlockIcon, HOTBAR } from './blocks.js';

const $ = (id) => document.getElementById(id);

export function createHud() {
  const el = {
    hud: $('hud'),
    pips: $('stonePips'),
    stoneCount: $('stoneCount'),
    lean: $('lean'),
    needle: $('leanNeedle'),
    leanRead: $('leanRead'),
    hotbar: $('hotbar'),
    hint: $('hint'),
    toast: $('toast'),
    title: $('title'),
    over: $('over'),
    overTitle: $('overTitle'),
    overReason: $('overReason'),
    overStats: $('overStats'),
    pause: $('pause'),
    depth: $('depth'),
    fps: $('fps'),
    mute: $('mute'),
    stage: $('stage'),
  };

  const slots = [];
  let toastTimer = 0;
  let hintTimer = 0;

  for (let i = 0; i < HOTBAR.length; i += 1) {
    const id = HOTBAR[i];
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.innerHTML = `<span class="n">${i + 1}</span><canvas width="16" height="16"></canvas><span class="c">0</span><span class="nm">${BLOCKS[id].name.toUpperCase()}</span>`;
    el.hotbar.appendChild(slot);
    const canvas = slot.querySelector('canvas');
    drawBlockIcon(canvas, id);
    slots.push({ root: slot, count: slot.querySelector('.c') });
  }

  // The red line sits at the real fraction of the dial where sliding starts.
  const frac = Math.min(46, (BALANCE.redLine / BALANCE.capsize) * 46);
  el.lean.querySelector('.redline.left').style.left = `${50 - frac}%`;
  el.lean.querySelector('.redline.right').style.right = `${50 - frac}%`;

  const pips = [];
  for (let i = 0; i < GOAL.sunstones; i += 1) {
    const pip = document.createElement('i');
    pip.className = 'pip';
    el.pips.appendChild(pip);
    pips.push(pip);
  }

  return {
    el,
    showHud(show) {
      el.hud.hidden = !show;
    },
    showTitle(show) {
      el.title.hidden = !show;
    },
    showPause(show) {
      if (el.pause) el.pause.hidden = !show;
    },
    setStones(count) {
      el.stoneCount.textContent = `${count}/${GOAL.sunstones}`;
      pips.forEach((pip, i) => pip.classList.toggle('lit', i < count));
    },
    setInventory(inventory, selected) {
      HOTBAR.forEach((id, i) => {
        slots[i].count.textContent = String(inventory[id] ?? 0);
        slots[i].root.classList.toggle('on', i === selected);
      });
    },
    setLean(leanX, amount) {
      const angle = Math.max(-1, Math.min(1, leanX / BALANCE.capsize)) * 78;
      const degrees = Math.round(leanX * 180 / Math.PI);
      // The number alone means nothing to a new player, so the dial says what it
      // means: steady, careful, or tipping past the red line.
      const word = amount > BALANCE.redLine ? 'TIPPING' : amount > BALANCE.redLine * 0.6 ? 'CAREFUL' : 'STEADY';
      el.needle.style.transform = `rotate(${angle}deg)`;
      el.leanRead.textContent = `${degrees}° · ${word}`;
      el.lean.classList.toggle('warn', amount > BALANCE.redLine * 0.6);
      el.lean.classList.toggle('danger', amount > BALANCE.redLine);
    },
    setDepth(y) {
      el.depth.textContent = `Y ${Math.round(y)}`;
    },
    setFps(fps) {
      el.fps.textContent = `${Math.round(fps)} FPS`;
    },
    setMuted(muted) {
      el.mute.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
      el.mute.classList.toggle('off', muted);
    },
    toast(message, seconds = 2.4) {
      el.toast.textContent = message;
      el.toast.classList.add('show');
      toastTimer = seconds;
    },
    hint(message, seconds = 8) {
      if (!message) {
        el.hint.classList.add('fade');
        return;
      }
      el.hint.textContent = message;
      el.hint.classList.remove('fade');
      hintTimer = seconds;
    },
    tickTimers(dt) {
      if (toastTimer > 0) {
        toastTimer -= dt;
        if (toastTimer <= 0) el.toast.classList.remove('show');
      }
      if (hintTimer > 0) {
        hintTimer -= dt;
        if (hintTimer <= 0) el.hint.classList.add('fade');
      }
    },
    showEnd({ won, title, reason, stats }) {
      el.over.hidden = false;
      el.over.classList.toggle('won', Boolean(won));
      el.overTitle.textContent = title;
      el.overReason.textContent = reason;
      el.overStats.innerHTML = stats;
      el.stage.classList.remove('playing');
    },
    hideEnd() {
      el.over.hidden = true;
    },
    setPlaying(playing) {
      el.stage.classList.toggle('playing', playing);
    },
  };
}
