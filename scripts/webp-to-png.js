// Приведение присланного скриншота к рабочему виду: WebP/JPEG → PNG нужного размера.
//
//   node scripts/webp-to-png.js assets/d2fakecodenew.png assets/d2fakecodelobby.png 1919x1079
//
// Зачем: d2-base.js читает PNG и разбирает его zlib-ом. Присланный из игры скриншот часто
// оказывается WebP под расширением .png и другого размера — такой файл сборка не примет.
// Размер кадра у шаблонов фиксированный (1919×1079), поэтому кадр масштабируется, а не
// подстраивается под исходник.
const fs = require('fs');
const path = require('path');

const SRC = process.argv[2];
const OUT = process.argv[3];
const TARGET = process.argv[4] || '';

if (!SRC || !OUT) {
  console.error('usage: node scripts/webp-to-png.js <src> <out> [1919x1079]');
  process.exit(1);
}

const { chromium } = require('playwright');

function sniff(file) {
  const head = fs.readFileSync(file).subarray(0, 12);

  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg';
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }

  return 'image/png';
}

(async () => {
  const mime = sniff(SRC);
  const source = `data:${mime};base64,${fs.readFileSync(SRC).toString('base64')}`;
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-gpu'] });

  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });

    const result = await page.evaluate(async ({ src, target }) => {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('decode failed'));
        image.src = src;
      });

      const natural = { width: img.naturalWidth, height: img.naturalHeight };
      const size = target
        ? { width: Number(target.split('x')[0]), height: Number(target.split('x')[1]) }
        : natural;

      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, size.width, size.height);

      return { natural, size, png: canvas.toDataURL('image/png') };
    }, { src: source, target: TARGET });

    fs.writeFileSync(OUT, Buffer.from(result.png.split(',')[1], 'base64'));

    console.log(`исходник: ${mime.replace('image/', '')} ${result.natural.width}×${result.natural.height}`);
    console.log(`записано: PNG ${result.size.width}×${result.size.height} → ${OUT}`);
  } finally {
    await browser.close();
  }
})();
