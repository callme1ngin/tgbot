// Сборка шаблона D2 Fake Code TEST: основа, шрифт ника и скрипт в одном HTML.
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const OUT = process.argv[3];

const base = fs.readFileSync(path.join(ROOT, 'assets', 'd2faketest_base.png')).toString('base64');
const font = fs.readFileSync(path.join(ROOT, 'assets', 'radiance.ttf')).toString('base64');

// Кегль и межбуквенный ника. По умолчанию игровые 32 и 1; переопределяются переменными окружения,
// чтобы подобрать под скриншот, не правя код.
const NAME_SIZE = Number(process.env.D2_NAME_SIZE || 40);
const NAME_SPACING = Number(process.env.D2_NAME_SPACING ?? 0);

// Номер друга после «FRIEND ID:». Подбирается так же — переменными окружения.
const FRIEND_ID_SIZE = Number(process.env.D2_ID_SIZE || 15.5);
const FRIEND_ID_SPACING = Number(process.env.D2_ID_SPACING ?? 0.5);
const FRIEND_ID_STROKE = Number(process.env.D2_ID_STROKE ?? 0.1);
const FRIEND_ID_WEIGHT = Number(process.env.D2_ID_WEIGHT ?? 400);

const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Dota 2 profile — Fake Code TEST</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #06121a; }
  canvas { display: block; }
  @font-face {
    font-family: "D2 Name";
    src: url(data:font/ttf;base64,${font}) format("truetype");
    font-weight: 400;
    font-style: normal;
  }
</style>
</head>
<body>
<canvas id="d2-image" width="1919" height="1079" aria-label="Dota 2 profile screenshot"></canvas>
<script>
(function () {
  'use strict';

  const W = 1919;
  const H = 1079;
  const canvas = document.getElementById('d2-image');
  const ctx = canvas.getContext('2d');

  // Три места с аватаркой: большая на странице, мини у вкладки PROFILE, нижняя в баре.
  const AVATARS = [
    { x: 264, y: 140, w: 136, h: 136 },
    { x: 429, y: 77, w: 24, h: 24 },
    { x: 48, y: 1002, w: 42, h: 42 }
  ];

  // Медаль звания: центр по X, низ и высота — по вшитой в фон медали. Высота умножается на rankScale:
  // звания выше «Рыцаря» в игре крупнее. Крупная медаль не уходит вверх молча — половину прироста
  // отдаём вниз (growDown), иначе крылья лезут на строку ника. topLimit держит её в полосе шапки
  // (светлая граница полосы проходит по y 220).
  const RANK = { centerX: 450, bottom: 206, height: 74, growDown: 0.9, topLimit: 117 };

  // Ник: начало строки, базовая линия, предел ширины.
  const NAME = { x: 500, baseline: 173, maxWidth: 380 };

  // Номер друга после «FRIEND ID:» — тот же стиль, что у вшитой надписи: тонкий, серый, с разрядкой.
  const FRIEND_ID = '595321095';
  const FRIEND_ID_BOX = { x: 704, baseline: 199 };
  const FRIEND_ID_SIZE = ${FRIEND_ID_SIZE};
  const FRIEND_ID_SPACING = ${FRIEND_ID_SPACING};
  const FRIEND_ID_COLOR = '#c6c9cf';
  const FRIEND_ID_STROKE = ${FRIEND_ID_STROKE};
  const FRIEND_ID_WEIGHT = ${FRIEND_ID_WEIGHT};

  // Radiance Regular, #FFFFFF, вес 400. Кегль и межбуквенный — как в игре.
  const NAME_SIZE = ${NAME_SIZE};
  const NAME_SPACING = ${NAME_SPACING};

  const bg = new Image();
  bg.src = 'data:image/png;base64,${base}';

  const bgReady = new Promise(function (resolve) {
    if (bg.complete && bg.naturalWidth) return resolve(true);
    bg.onload = function () { resolve(true); };
    bg.onerror = function () { resolve(false); };
  });

  function loadImage(src) {
    return new Promise(function (resolve) {
      if (!src) return resolve(null);

      const img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = String(src);
    });
  }

  // Вписываем картинку в рамку по принципу cover: заполняем целиком, лишнее обрезаем.
  function drawCover(img, box) {
    const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const sw = box.w / scale;
    const sh = box.h / scale;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;

    ctx.drawImage(img, sx, sy, sw, sh, box.x, box.y, box.w, box.h);
  }

  // Прозрачные поля иконки звания: масштабируем по содержимому, а не по всему квадрату.
  function contentBox(img) {
    const probe = document.createElement('canvas');
    probe.width = img.naturalWidth;
    probe.height = img.naturalHeight;

    const pctx = probe.getContext('2d');
    pctx.drawImage(img, 0, 0);

    const data = pctx.getImageData(0, 0, probe.width, probe.height).data;
    let minX = probe.width;
    let minY = probe.height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < probe.height; y++) {
      for (let x = 0; x < probe.width; x++) {
        if (data[(y * probe.width + x) * 4 + 3] < 16) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }

    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function drawRank(img, scaleFactor) {
    const box = contentBox(img);

    if (!box) {
      return;
    }

    // Звание выше «Рыцаря» крупнее. Часть прироста уводим вниз, чтобы медаль не задиралась на ник.
    const factor = Number(scaleFactor) > 0 ? Number(scaleFactor) : 1;
    const scale = (RANK.height * factor) / box.h;
    const dw = box.w * scale;
    const dh = box.h * scale;
    let bottom = RANK.bottom + (dh - RANK.height) * RANK.growDown;

    // Верх медали не должен выходить за полосу шапки: иначе она растёт в заголовок.
    if (bottom - dh < RANK.topLimit) {
      bottom = RANK.topLimit + dh;
    }

    ctx.drawImage(
      img,
      box.x, box.y, box.w, box.h,
      Math.round(RANK.centerX - dw / 2), Math.round(bottom - dh), Math.round(dw), Math.round(dh)
    );
  }

  function drawName(value) {
    const text = String(value || '').trim();

    if (!text) {
      return;
    }

    const font = '400 ' + NAME_SIZE + 'px "D2 Name", Arial, Helvetica, sans-serif';
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    // Межбуквенный интервал как в игре. Если браузер его не знает — рисуем без него.
    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = NAME_SPACING + 'px';
    }

    const natural = ctx.measureText(text).width || 1;
    let squeeze = 1;

    // Длинный ник ужимаем в предел ширины, короткий не растягиваем.
    if (natural > NAME.maxWidth) {
      squeeze = NAME.maxWidth / natural;
    }

    ctx.translate(NAME.x, NAME.baseline);
    ctx.scale(squeeze, 1);

    // У настоящего ника лёгкая тень: без неё текст «висит» над градиентом.
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  // Номер друга после «FRIEND ID:». Цифры вшитые стёрты, поэтому рисуем свои — тем же серым,
  // с той же разрядкой, что у соседней надписи. Каждую цифру ставим на целый пиксель: при дробном
  // кегле и дробной разрядке браузер кладёт глифы на полупиксели, и строка выглядит размытой.
  function drawFriendId() {
    ctx.save();
    ctx.font = FRIEND_ID_WEIGHT + ' ' + FRIEND_ID_SIZE + 'px "D2 Name", Arial, Helvetica, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = '0px';
    }

    ctx.fillStyle = FRIEND_ID_COLOR;
    ctx.globalAlpha = 0.94;
    ctx.strokeStyle = FRIEND_ID_COLOR;
    ctx.lineWidth = FRIEND_ID_STROKE;

    const baseline = Math.round(FRIEND_ID_BOX.baseline);
    let position = FRIEND_ID_BOX.x;

    for (const digit of FRIEND_ID) {
      const x = Math.round(position);

      // Микроподводка: у вшитых цифр края плотнее, и без неё строка кажется тоньше при том же
      // кегле. Штрих идёт первым, заливка перекрывает его внутреннюю половину.
      if (FRIEND_ID_STROKE > 0) {
        ctx.strokeText(digit, x, baseline);
      }

      ctx.fillText(digit, x, baseline);
      position += ctx.measureText(digit).width + FRIEND_ID_SPACING;
    }

    ctx.restore();
  }

  async function render(data) {
    const values = data || {};
    await bgReady;

    const avatar = await loadImage(values.avatar);
    const rank = values.rank ? await loadImage(values.rank) : null;

    // Шрифт надо запустить явно: document.fonts.ready ждёт только те, что уже начали грузиться,
    // а canvas-текст сам загрузку не инициирует — без этого ник рисуется системным.
    if (document.fonts) {
      await document.fonts.load(NAME_SIZE + 'px "D2 Name"', 'Elissa Привет');
      await document.fonts.ready;
    }

    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bg, 0, 0, W, H);

    if (avatar) {
      for (const box of AVATARS) {
        drawCover(avatar, box);
      }
    }

    if (rank) {
      drawRank(rank, values.rankScale);
    }

    drawName(values.nick);
    drawFriendId();
    return true;
  }

  window.renderD2FakeTest = async function (data) {
    try {
      return await render(data);
    } catch (error) {
      return 'render error: ' + (error && error.message ? error.message : error);
    }
  };

  window.d2Ready = bgReady;
  window.d2TemplateInfo = function () {
    return { width: W, height: H };
  };
})();
</script>
</body>
</html>
`;

fs.writeFileSync(OUT, html, 'utf8');
console.log(`готово: ${OUT}, ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} МБ`);
