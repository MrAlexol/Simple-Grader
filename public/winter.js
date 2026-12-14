(() => {
  const STORAGE_KEY = "simple_grader_winter_enabled";
  const canvas = document.getElementById("snowCanvas");
  const toggleBtn = document.getElementById("toggleWinterBtn");
  const taskCard = document.getElementById("taskCard");
  const resultsOverlay = document.getElementById("resultsOverlay");

  if (!canvas || !toggleBtn) return;

  const ctx = canvas.getContext("2d");
  const STEP = 4;
  const MAX_BOTTOM_SNOW = 54;
  const MAX_CARD_SNOW = 22;
  const CARD_RADIUS = 16; // Совпадает с border-radius у .taskCard

  let width = 0;
  let height = 0;
  let dpr = 1;

  let bottomPile = [];
  let cardPile = [];
  let flakes = [];
  let animationId = null;

  let winterEnabled = localStorage.getItem(STORAGE_KEY) !== "false";

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cols = Math.ceil(width / STEP) + 2;
    const nextBottom = new Array(cols).fill(0);
    for (let i = 0; i < Math.min(bottomPile.length, cols); i++) {
      nextBottom[i] = bottomPile[i];
    }
    bottomPile = nextBottom;

    initFlakes();
  }

  function initFlakes() {
    const targetCount = Math.min(
      180,
      Math.max(70, Math.floor((width * height) / 11000)),
    );
    flakes = [];
    for (let i = 0; i < targetCount; i++) {
      flakes.push(createFlake(true));
    }
  }

  function createFlake(randomY = false) {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10 - Math.random() * 40,
      r: 1.4 + Math.random() * 2.6,
      vy: 0.65 + Math.random() * 1.35,
      vx: (Math.random() - 0.5) * 0.4,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.015 + Math.random() * 0.025,
      alpha: 0.45 + Math.random() * 0.5,
    };
  }

  function getVisibleCardRect() {
    if (!taskCard || taskCard.offsetParent === null) return null;
    const rect = taskCard.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return rect;
  }

  function syncCardPileLength(cardRect) {
    if (!cardRect) {
      cardPile = [];
      return;
    }
    // Небольшой отступ от самых крайних точек скругления (4px с каждой стороны)
    const usableWidth = Math.max(20, cardRect.width - 8);
    const cols = Math.ceil(usableWidth / STEP) + 1;
    if (cardPile.length !== cols) {
      const next = new Array(cols).fill(0);
      for (let i = 0; i < Math.min(cardPile.length, cols); i++) {
        next[i] = cardPile[i];
      }
      cardPile = next;
    }
  }

  // Вычисляет Y-координату верхней грани карточки с учётом скругления углов
  function getCardSurfaceY(cardRect, x) {
    const r = CARD_RADIUS;
    const leftArcEnd = cardRect.left + r;
    const rightArcStart = cardRect.right - r;

    if (x < leftArcEnd) {
      const dx = leftArcEnd - x;
      const dy = r - Math.sqrt(Math.max(0, r * r - dx * dx));
      return cardRect.top + dy;
    }
    if (x > rightArcStart) {
      const dx = x - rightArcStart;
      const dy = r - Math.sqrt(Math.max(0, r * r - dx * dx));
      return cardRect.top + dy;
    }
    return cardRect.top;
  }

  // Осыпание снега: выравнивание бугров и естественный скат по краям
  function relaxPile(pile, maxHeight, shedEdges = false, cardRect = null) {
    if (pile.length < 2) return;

    // 1. Выравниваем соседние столбцы (более мягкий порог для плавного гребня)
    for (let i = 0; i < pile.length - 1; i++) {
      const diff = pile[i] - pile[i + 1];
      if (Math.abs(diff) > 1.1) {
        const transfer = diff * 0.28;
        pile[i] -= transfer;
        pile[i + 1] += transfer;
      }
      if (pile[i] > maxHeight) {
        pile[i] *= 0.996;
      }
    }

    // 2. По краям карточки снег соскальзывает вниз, формируя плавный сход на нет
    if (shedEdges) {
      const edgeZone = Math.min(6, Math.floor(pile.length / 4));
      for (let k = 0; k < edgeZone; k++) {
        // Чем ближе к краю (k = 0), тем сильнее соскальзывает снег
        const keepFactor = 0.86 + (k / edgeZone) * 0.13;
        const leftIdx = k;
        const rightIdx = pile.length - 1 - k;

        const leftLost = pile[leftIdx] * (1 - keepFactor);
        const rightLost = pile[rightIdx] * (1 - keepFactor);

        pile[leftIdx] -= leftLost;
        pile[rightIdx] -= rightLost;

        // Если осыпалось заметно — пускаем вниз сорвавшуюся снежинку
        if (
          cardRect &&
          leftLost > 0.14 &&
          Math.random() < 0.35 &&
          flakes.length < 240
        ) {
          flakes.push({
            x: cardRect.left + 4 + Math.random() * 6,
            y: cardRect.top + 8,
            r: 1.3 + Math.random() * 1.4,
            vy: 1.1 + Math.random() * 1.2,
            vx: -0.2 - Math.random() * 0.3,
            swayPhase: Math.random() * Math.PI * 2,
            swaySpeed: 0.02,
            alpha: 0.75,
          });
        }
        if (
          cardRect &&
          rightLost > 0.14 &&
          Math.random() < 0.35 &&
          flakes.length < 240
        ) {
          flakes.push({
            x: cardRect.right - 4 - Math.random() * 6,
            y: cardRect.top + 8,
            r: 1.3 + Math.random() * 1.4,
            vy: 1.1 + Math.random() * 1.2,
            vx: 0.2 + Math.random() * 0.3,
            swayPhase: Math.random() * Math.PI * 2,
            swaySpeed: 0.02,
            alpha: 0.75,
          });
        }
      }
    }
  }

  function addSnowToPile(pile, index, amount, maxHeight) {
    if (index < 0 || index >= pile.length) return;
    // Широкое гауссово распределение при падении снежинки даёт мягкие холмы без мелких зубцов
    for (let offset = -4; offset <= 4; offset++) {
      const idx = index + offset;
      if (idx >= 0 && idx < pile.length) {
        const weight = Math.exp(-(offset * offset) / 5.5);
        pile[idx] = Math.min(maxHeight + 4, pile[idx] + amount * weight * 0.55);
      }
    }
  }

  function drawBottomPile() {
    if (!bottomPile || bottomPile.length < 2) return;

    let hasSnow = false;
    for (let i = 0; i < bottomPile.length; i++) {
      if (bottomPile[i] > 0.25) {
        hasSnow = true;
        break;
      }
    }
    if (!hasSnow) return;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, height + 2);

    for (let i = 0; i < bottomPile.length; i++) {
      const px = i * STEP;
      const py = height - bottomPile[i];
      if (i === 0) {
        ctx.lineTo(px, py);
      } else {
        const prevX = (i - 1) * STEP;
        const prevY = height - bottomPile[i - 1];
        ctx.quadraticCurveTo(prevX, prevY, (prevX + px) / 2, (prevY + py) / 2);
      }
    }

    ctx.lineTo((bottomPile.length - 1) * STEP, height + 2);
    ctx.closePath();

    const grad = ctx.createLinearGradient(
      0,
      height - MAX_BOTTOM_SNOW,
      0,
      height + 2,
    );
    grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    grad.addColorStop(0.65, "rgba(225, 240, 255, 0.88)");
    grad.addColorStop(1, "rgba(185, 215, 248, 0.82)");

    ctx.fillStyle = grad;
    ctx.shadowColor = "rgba(170, 215, 255, 0.35)";
    ctx.shadowBlur = 8;
    ctx.fill();
    ctx.restore();
  }

  function drawCardPile(cardRect, startX) {
    if (!cardPile || cardPile.length < 2) return;

    let hasSnow = false;
    for (let i = 0; i < cardPile.length; i++) {
      if (cardPile[i] > 0.25) {
        hasSnow = true;
        break;
      }
    }
    if (!hasSnow) return;

    const endX = startX + (cardPile.length - 1) * STEP;

    ctx.save();
    ctx.beginPath();

    // Начинаем с левого края точно на поверхности скругления карточки
    ctx.moveTo(startX, getCardSurfaceY(cardRect, startX) + 1);

    // Верхний контур сугроба
    for (let i = 0; i < cardPile.length; i++) {
      const px = startX + i * STEP;
      const baseY = getCardSurfaceY(cardRect, px);
      const py = baseY - cardPile[i];

      if (i === 0) {
        ctx.lineTo(px, py);
      } else {
        const prevX = startX + (i - 1) * STEP;
        const prevBaseY = getCardSurfaceY(cardRect, prevX);
        const prevY = prevBaseY - cardPile[i - 1];
        ctx.quadraticCurveTo(prevX, prevY, (prevX + px) / 2, (prevY + py) / 2);
      }
    }

    // Нижний контур повторяет верхнюю грань и скругления углов карточки справа налево
    for (let i = cardPile.length - 1; i >= 0; i--) {
      const px = startX + i * STEP;
      const baseY = getCardSurfaceY(cardRect, px) + 1.5;
      ctx.lineTo(px, baseY);
    }

    ctx.closePath();

    const grad = ctx.createLinearGradient(
      0,
      cardRect.top - MAX_CARD_SNOW,
      0,
      cardRect.top + 8,
    );
    grad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    grad.addColorStop(0.65, "rgba(225, 240, 255, 0.9)");
    grad.addColorStop(1, "rgba(185, 215, 248, 0.85)");

    ctx.fillStyle = grad;
    ctx.shadowColor = "rgba(170, 215, 255, 0.35)";
    ctx.shadowBlur = 7;
    ctx.fill();
    ctx.restore();
  }

  function step() {
    if (!winterEnabled) return;

    function isResultsOpen() {
      return resultsOverlay && !resultsOverlay.classList.contains("hidden");
    }

    if (isResultsOpen()) {
      ctx.clearRect(0, 0, width, height);
      animationId = requestAnimationFrame(step);
      return;
    }

    ctx.clearRect(0, 0, width, height);

    const cardRect = getVisibleCardRect();
    syncCardPileLength(cardRect);

    const cardInset = 4;
    const cardStartX = cardRect ? cardRect.left + cardInset : 0;
    const cardEndX = cardRect ? cardRect.right - cardInset : 0;

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.swayPhase += f.swaySpeed;
      f.x += f.vx + Math.sin(f.swayPhase) * 0.45;
      f.y += f.vy;

      if (f.x < -10) f.x = width + 10;
      if (f.x > width + 10) f.x = -10;

      let landed = false;

      // 1. Приземление на верхнюю грань карточки с учётом скруглённых краёв
      if (
        cardRect &&
        cardRect.top > 10 &&
        f.x >= cardStartX &&
        f.x <= cardEndX
      ) {
        const col = Math.floor((f.x - cardStartX) / STEP);
        const cardSurface = getCardSurfaceY(cardRect, f.x);
        const snowSurface = cardSurface - (cardPile[col] || 0);
        if (f.y >= snowSurface && f.y <= cardSurface + 8) {
          addSnowToPile(cardPile, col, f.r * 0.36, MAX_CARD_SNOW);
          landed = true;
        }
      }

      // 2. Приземление в нижней части экрана
      if (!landed) {
        const bCol = Math.max(
          0,
          Math.min(bottomPile.length - 1, Math.floor(f.x / STEP)),
        );
        const bottomSurfaceY = height - (bottomPile[bCol] || 0);
        if (f.y >= bottomSurfaceY) {
          addSnowToPile(bottomPile, bCol, f.r * 0.38, MAX_BOTTOM_SNOW);
          landed = true;
        }
      }

      if (landed) {
        // Возвращаем базовое количество снежинок в норму, если были лишние осыпавшиеся
        if (
          flakes.length >
          Math.min(180, Math.max(70, Math.floor((width * height) / 11000)))
        ) {
          flakes.splice(i, 1);
          i--;
        } else {
          flakes[i] = createFlake(false);
        }
        continue;
      }

      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(240, 248, 255, ${f.alpha})`;
      ctx.fill();
    }

    relaxPile(bottomPile, MAX_BOTTOM_SNOW, false);
    drawBottomPile();

    if (cardRect && cardRect.top > 0 && cardRect.top < height) {
      relaxPile(cardPile, MAX_CARD_SNOW, true, cardRect);
      drawCardPile(cardRect, cardStartX);
    }

    animationId = requestAnimationFrame(step);
  }

  function applyThemeState(enabled) {
    winterEnabled = enabled;
    localStorage.setItem(STORAGE_KEY, String(enabled));

    document.body.classList.toggle("winter-theme", enabled);
    toggleBtn.textContent = enabled ? "❄️ Выключить зиму" : "❄️ Включить зиму";

    if (enabled) {
      if (!animationId) {
        resize();
        animationId = requestAnimationFrame(step);
      }
    } else {
      if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
      bottomPile.fill(0);
      cardPile.fill(0);
      ctx.clearRect(0, 0, width, height);
    }
  }

  toggleBtn.addEventListener("click", () => {
    applyThemeState(!winterEnabled);
  });

  window.addEventListener("resize", () => {
    if (winterEnabled) resize();
  });

  resize();
  applyThemeState(winterEnabled);
})();
