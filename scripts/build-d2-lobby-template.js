// Сборка шаблона D2 Fake Code (лобби): основа, шрифт и скрипт в одном HTML.
//   node scripts/build-d2-lobby-template.js <корень> <куда>
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const OUT = process.argv[3];

const base = fs.readFileSync(path.join(ROOT, 'assets', 'd2fakecodelobby_base.png')).toString('base64');
const font = fs.readFileSync(path.join(ROOT, 'assets', 'radiance.ttf')).toString('base64');

// Кегль ника и номер в модалке — подбираются по скриншоту, переопределяются переменными окружения.
const NAME_SIZE = Number(process.env.D2_LOBBY_NAME_SIZE || 24);
const NAME_SPACING = Number(process.env.D2_LOBBY_NAME_SPACING ?? 0);
const ID_SIZE = Number(process.env.D2_LOBBY_ID_SIZE || 17.5);
const ID_SPACING = Number(process.env.D2_LOBBY_ID_SPACING ?? 0.1);
// Сужение глифов, обводка и размытие: под скриншот, а не под чистый текст.
const ID_SQUEEZE = Number(process.env.D2_LOBBY_ID_SQUEEZE ?? 0.9);
const ID_BLUR = Number(process.env.D2_LOBBY_ID_BLUR ?? 0.3);
const ID_STROKE = Number(process.env.D2_LOBBY_ID_STROKE ?? 0);
const ID_COLOR = process.env.D2_LOBBY_ID_COLOR || '#fbfcfe';

// Затемнение лобби: вшитые элементы на скриншоте притушены настолько, что от белого остаётся ~17%.
// Наши элементы рисуются тем же множителем, иначе они светятся поверх тёмного фона.
const DIM_KEEP = Number(process.env.D2_LOBBY_DIM ?? 0.17);

const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Dota 2 lobby — Fake Code</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #0b131a; }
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
<canvas id="d2-lobby" width="1919" height="1079" aria-label="Dota 2 lobby screenshot"></canvas>
<script>
(function () {
  'use strict';

  const W = 1919;
  const H = 1079;
  const canvas = document.getElementById('d2-lobby');
  const ctx = canvas.getContext('2d');

  // Две аватарки: слева в профиле и внизу в баре.
  const AVATARS = [
    { x: 40, y: 108, w: 58, h: 58 },
    { x: 48, y: 1002, w: 42, h: 42 }
  ];

  // Ник слева: начало строки, базовая линия, предел ширины.
  const NAME = { x: 114, baseline: 138, maxWidth: 200 };
  const NAME_SIZE = ${NAME_SIZE};
  const NAME_SPACING = ${NAME_SPACING};

  // Медаль звания слева от ника. growDown — какая часть прироста уходит вниз при крупном звании,
  // topLimit — выше этой линии медаль не поднимается.
  const RANK = { centerX: 357, bottom: 154, height: 52, growDown: 0.9, topLimit: 70 };

  // Номер в модалке. Цвет, кегль и начало строки — как у вшитой подписи «Your Friend ID is:»:
  // номер продолжает фразу, а не спорит с ней. Начало — сразу после двоеточия с пробелом.
  const FRIEND_ID = '595321095';
  const FRIEND_ID_BOX = { x: 984, baseline: 558 };
  const FRIEND_ID_SIZE = ${ID_SIZE};
  const FRIEND_ID_SPACING = ${ID_SPACING};
  const FRIEND_ID_COLOR = '${ID_COLOR}';
  const FRIEND_ID_SQUEEZE = ${ID_SQUEEZE};
  const FRIEND_ID_BLUR = ${ID_BLUR};
  const FRIEND_ID_STROKE = ${ID_STROKE};

  const DIM_KEEP = ${DIM_KEEP};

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

  function drawCover(target, img, box) {
    const scale = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const sw = box.w / scale;
    const sh = box.h / scale;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;

    target.drawImage(img, sx, sy, sw, sh, box.x, box.y, box.w, box.h);
  }

  // Прозрачные поля иконки звания: масштабируем по содержимому.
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

  function drawRank(target, img, scaleFactor) {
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

    // Верх медали не должен выходить за шапку лобби.
    if (bottom - dh < RANK.topLimit) {
      bottom = RANK.topLimit + dh;
    }

    target.drawImage(
      img,
      box.x, box.y, box.w, box.h,
      Math.round(RANK.centerX - dw / 2), Math.round(bottom - dh), Math.round(dw), Math.round(dh)
    );
  }

  function drawName(target, value) {
    const text = String(value || '').trim();

    if (!text) {
      return;
    }

    target.save();
    target.font = '400 ' + NAME_SIZE + 'px "D2 Name", Arial, Helvetica, sans-serif';
    target.textAlign = 'left';
    target.textBaseline = 'alphabetic';
    target.fillStyle = '#ffffff';

    if ('letterSpacing' in target) {
      target.letterSpacing = NAME_SPACING + 'px';
    }

    const natural = target.measureText(text).width || 1;
    let squeeze = 1;

    if (natural > NAME.maxWidth) {
      squeeze = NAME.maxWidth / natural;
    }

    target.translate(NAME.x, NAME.baseline);
    target.scale(squeeze, 1);
    target.fillText(text, 0, 0);
    target.restore();
  }

  // Номер рисуется с лёгким размытием и суженным по горизонтали: фон кадра — скриншот, растянутый
  // до 1919 из 1536, и цифры в нём мягкие. Резкий текст рядом с ним читается как вставка.
  function drawFriendId(target) {
    target.save();
    target.font = '400 ' + FRIEND_ID_SIZE + 'px "D2 Name", Arial, Helvetica, sans-serif';
    target.textAlign = 'left';
    target.textBaseline = 'alphabetic';
    target.fillStyle = FRIEND_ID_COLOR;

    if ('letterSpacing' in target) {
      target.letterSpacing = '0px';
    }

    if (FRIEND_ID_BLUR > 0 && 'filter' in target) {
      target.filter = 'blur(' + FRIEND_ID_BLUR + 'px)';
    }

    // Обводка тем же цветом: после сужения и размытия штрихи худеют, а в игре цифры заметно плотнее
    // подписи. Половина ширины обводки уходит внутрь глифа, поэтому берём её в два раза больше
    // нужного прироста.
    if (FRIEND_ID_STROKE > 0) {
      target.strokeStyle = FRIEND_ID_COLOR;
      target.lineWidth = FRIEND_ID_STROKE;
      target.lineJoin = 'round';
    }

    // Сужение по горизонтали вокруг начала строки: глифы уже, шаг при этом остаётся своим.
    const x0 = FRIEND_ID_BOX.x;
    const baseline = Math.round(FRIEND_ID_BOX.baseline);

    target.translate(x0, 0);
    target.scale(FRIEND_ID_SQUEEZE, 1);
    target.translate(-x0, 0);

    let position = x0;

    for (const digit of FRIEND_ID) {
      if (FRIEND_ID_STROKE > 0) {
        target.strokeText(digit, Math.round(position), baseline);
      }

      target.fillText(digit, Math.round(position), baseline);

      // Шаг считается по суженной ширине: иначе глифы худеют, а промежутки между ними растут.
      position += target.measureText(digit).width * FRIEND_ID_SQUEEZE + FRIEND_ID_SPACING;
    }

    target.restore();
  }

  async function render(data) {
    const values = data || {};
    await bgReady;

    const avatar = await loadImage(values.avatar);
    const rank = values.rank ? await loadImage(values.rank) : null;

    if (document.fonts) {
      await document.fonts.load(NAME_SIZE + 'px "D2 Name"', 'Elissa Привет');
      await document.fonts.ready;
    }

    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bg, 0, 0, W, H);

    // Всё, что под затемнением, рисуется на отдельном слое, а потом притушается одним множителем —
    // так наши элементы совпадают по яркости с вшитыми, а не светятся поверх тёмного фона.
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    const lctx = layer.getContext('2d');

    if (avatar) {
      for (const box of AVATARS) {
        drawCover(lctx, avatar, box);
      }
    }

    if (rank) {
      drawRank(lctx, rank, values.rankScale);
    }

    drawName(lctx, values.nick);

    lctx.globalCompositeOperation = 'source-atop';
    lctx.fillStyle = 'rgba(0, 0, 0, ' + (1 - DIM_KEEP).toFixed(4) + ')';
    lctx.fillRect(0, 0, W, H);

    ctx.drawImage(layer, 0, 0);

    // Модалка поверх затемнения: номер в полную силу.
    drawFriendId(ctx);
    return true;
  }

  window.renderD2Lobby = async function (data) {
    try {
      return await render(data);
    } catch (error) {
      return 'render error: ' + (error && error.message ? error.message : error);
    }
  };

  window.d2LobbyReady = bgReady;
  window.d2LobbyInfo = function () {
    return { width: W, height: H };
  };
})();
</script>
</body>
</html>
`;

fs.writeFileSync(OUT, html, 'utf8');
console.log(`готово: ${OUT}, ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} МБ`);
