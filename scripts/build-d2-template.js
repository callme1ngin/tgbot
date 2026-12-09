// Сборка шаблона D2 Fake Code TEST: основа, шрифт ника и скрипт в одном HTML.
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const OUT = process.argv[3];

const base = fs.readFileSync(path.join(ROOT, 'assets', 'd2faketest_base.png')).toString('base64');
const font = fs.readFileSync(path.join(ROOT, 'assets', 'Radiance_Sans.ttf')).toString('base64');
const fallbackFont = fs.readFileSync(path.join(ROOT, 'assets', 'segoe-ui.ttf')).toString('base64');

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
  /* Radiance — шрифт игры, но кириллицы в файле нет: русские ники идут этим запасным. */
  @font-face {
    font-family: "D2 Fallback";
    src: url(data:font/ttf;base64,${fallbackFont}) format("truetype");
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

  // Медаль звания: центр по X, низ и высота — по вшитой в фон медали.
  const RANK = { centerX: 450, bottom: 206, height: 74 };

  // Ник: начало строки, базовая линия, предел ширины.
  const NAME = { x: 503, baseline: 172, maxWidth: 380 };

  // Кегль и сжатие сняты с файла Radiance: высота заглавных 29 px требует 41.4 px, а «Elissa» при
  // этом кегле выходит 86.7 px — растягиваем на 1.027, чтобы попасть в 89 px исходника.
  const NAME_SIZE = 41.4;
  const NAME_SQUEEZE = 1.027;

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

  function drawRank(img) {
    const box = contentBox(img);

    if (!box) {
      return;
    }

    const scale = RANK.height / box.h;
    const dw = box.w * scale;
    const dh = box.h * scale;

    ctx.drawImage(
      img,
      box.x, box.y, box.w, box.h,
      Math.round(RANK.centerX - dw / 2), Math.round(RANK.bottom - dh), Math.round(dw), Math.round(dh)
    );
  }

  function drawName(value) {
    const text = String(value || '').trim();

    if (!text) {
      return;
    }

    const font = NAME_SIZE + 'px "D2 Name", "D2 Fallback", Arial, Helvetica, sans-serif';
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const natural = ctx.measureText(text).width || 1;
    let squeeze = NAME_SQUEEZE;

    // Длинный ник ужимаем в предел ширины, короткий не растягиваем.
    if (natural * squeeze > NAME.maxWidth) {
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

  async function render(data) {
    const values = data || {};
    await bgReady;

    const avatar = await loadImage(values.avatar);
    const rank = values.rank ? await loadImage(values.rank) : null;

    // Шрифт надо запустить явно: document.fonts.ready ждёт только те, что уже начали грузиться,
    // а canvas-текст сам загрузку не инициирует — без этого ник рисуется системным.
    if (document.fonts) {
      await document.fonts.load(NAME_SIZE + 'px "D2 Name"', 'Elissa');
      await document.fonts.load(NAME_SIZE + 'px "D2 Fallback"', 'Привет');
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
      drawRank(rank);
    }

    drawName(values.nick);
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
