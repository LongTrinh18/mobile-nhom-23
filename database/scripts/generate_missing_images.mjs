import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../storage/product-images/products');

const templateImage1 = join(root, 'AT001/white/1.webp');
const templateImage2 = join(root, 'AT001/white/2.webp');

const newProductColorMap = {
  WSH001: ['white', 'pink'],
  WDR001: ['black', 'navy'],
  WPT001: ['beige', 'black'],
  KTS001: ['yellow', 'white'],
  KJK001: ['red', 'navy'],
  KPT001: ['grey'],
  BBD001: ['pink', 'blue'],
  BRP001: ['white'],
};

let count = 0;
for (const [code, colors] of Object.entries(newProductColorMap)) {
  for (const color of colors) {
    const folder = join(root, code, color);
    if (!existsSync(folder)) {
      mkdirSync(folder, { recursive: true });
    }
    const img1 = join(folder, '1.webp');
    const img2 = join(folder, '2.webp');
    if (!existsSync(img1)) {
      copyFileSync(templateImage1, img1);
      count++;
    }
    if (!existsSync(img2)) {
      copyFileSync(templateImage2, img2);
      count++;
    }
  }
}

console.log(`Đã tạo thành công ${count} tệp WebP ảnh sản phẩm còn thiếu trong storage/product-images/products/`);
